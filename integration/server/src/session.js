'use strict';
/**
 * 会话与鉴权模块：HS256 JWT + HttpOnly/Secure Cookie，独立于上游 PlayEdu sa-token。
 */
const SESSION_ISSUER = 'studyflow-hub';

function createSession({ jwt, cookie, SESSION_SECRET }) {
  function signSession(user) {
    return jwt.sign(
      { uid: user.id, role: user.role, name: user.name, email: user.email },
      SESSION_SECRET,
      { algorithm: 'HS256', expiresIn: '7d', issuer: SESSION_ISSUER },
    );
  }
  function verifySession(token) {
    if (!token) return null;
    try {
      const payload = jwt.verify(token, SESSION_SECRET, { algorithms: ['HS256'], issuer: SESSION_ISSUER });
      return payload && typeof payload === 'object' ? payload : null;
    } catch {
      return null;
    }
  }
  function parseCookies(req) {
    return cookie.parse(req.headers.cookie || '');
  }
  function setSessionCookie(res, user, req) {
    const token = signSession(user);
    const secure = !!(req && (req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https')) || process.env.NODE_ENV === 'production';
    res.setHeader('Set-Cookie', cookie.serialize('hub_session', token, { maxAge: 7 * 86400, path: '/', httpOnly: true, sameSite: 'lax', ...(secure ? { secure: true } : {}) }));
  }
  function clearSessionCookie(res, req) {
    const secure = !!(req && (req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https')) || process.env.NODE_ENV === 'production';
    res.setHeader('Set-Cookie', cookie.serialize('hub_session', '', { maxAge: 0, path: '/', httpOnly: true, sameSite: 'lax', ...(secure ? { secure: true } : {}) }));
  }
  function auth(role) {
    return (req, res, next) => {
      const s = verifySession(parseCookies(req).hub_session);
      if (!s) return res.status(401).json({ error: '未登录或登录已过期' });
      if (role && s.role !== role) return res.status(403).json({ error: '没有权限执行此操作' });
      req.user = s;
      next();
    };
  }

  return { signSession, verifySession, parseCookies, setSessionCookie, clearSessionCookie, auth };
}

module.exports = { createSession, SESSION_ISSUER };
