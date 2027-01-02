package cn.badhope.studyflow;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.content.SharedPreferences;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final String HOME_URL = "https://study.badhope.top/";
    private static final int FILE_CHOOSER_CODE = 1001;
    private static final int LOCATION_PERMISSION_CODE = 1002;

    private WebView webView;
    private ProgressBar progressBar;
    private ValueCallback<Uri[]> fileCallback;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private long lastBackAt = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 21) {
            window.setStatusBarColor(Color.parseColor("#12332B"));
            window.setNavigationBarColor(Color.parseColor("#F4F0E7"));
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#F4F0E7"));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#F4F0E7"));
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3));
        root.addView(progressBar, lp);
        setContentView(root);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setGeolocationEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " StudyFlowAndroid/1.7.0");

        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(webView, true);
        NativeNotify.ensureChannel(this);
        NativeNotify.askPermission(this);
        NativeNotify.schedule(this);
        NotifyService.start(this);

        webView.addJavascriptInterface(new ShareBridge(), "StudyFlowAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progressBar.setVisibility(View.GONE);
                CookieManager.getInstance().flush();
                // 无论是否为空都同步：退出登录后必须清掉本地保存的会话 Cookie，避免离线轮询继续使用旧会话
                NativeNotify.saveCookie(MainActivity.this, CookieManager.getInstance().getCookie(HOME_URL));
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    progressBar.setVisibility(View.GONE);
                    String html = "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'></head>" +
                        "<body style='margin:0;background:#f4f0e7;color:#182e28;font-family:sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;box-sizing:border-box'>" +
                        "<div style='max-width:420px;text-align:center'><div style='width:64px;height:64px;line-height:64px;border-radius:16px;background:#1d463b;color:#f4ecd9;font-size:34px;font-family:serif;margin:0 auto 16px'>学</div>" +
                        "<h1 style='font-size:24px;margin:0 0 10px;font-family:serif'>网络走丢了</h1>" +
                        "<p style='color:#5f706c;line-height:1.8;margin:0 0 20px'>暂时连不上学习不通。检查网络后点下面按钮重新加载。</p>" +
                        "<a href='" + HOME_URL + "' style='display:inline-block;padding:13px 24px;border-radius:12px;background:#1d463b;color:#fff;text-decoration:none;font-weight:600'>重新加载</a></div></body></html>";
                    view.loadDataWithBaseURL(HOME_URL, html, "text/html", "utf-8", null);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
                progressBar.setProgress(newProgress);
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                geoOrigin = origin;
                geoCallback = callback;
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false);
                    geoCallback = null;
                } else {
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, LOCATION_PERMISSION_CODE);
                }
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback, FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                    fileCallback = null;
                }
                fileCallback = filePathCallback;
                try {
                    Intent intent = params.createIntent();
                    startActivityForResult(intent, FILE_CHOOSER_CODE);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    Toast.makeText(MainActivity.this, "无法打开文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            String name = URLUtil.guessFileName(url, contentDisposition, mimetype);
            enqueueNativeDownload(url, name, mimetype, userAgent);
        });

        if (savedInstanceState == null) {
            webView.loadUrl(HOME_URL);
        } else {
            webView.restoreState(savedInstanceState);
        }
    }


    public class ShareBridge {
        @JavascriptInterface
        public void share(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent send = new Intent(Intent.ACTION_SEND);
                        send.setType("text/plain");
                        send.putExtra(Intent.EXTRA_TEXT, text == null ? HOME_URL : text);
                        startActivity(Intent.createChooser(send, "分享到"));
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "分享失败", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }

        @JavascriptInterface
        public void syncSession() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    String ck = CookieManager.getInstance().getCookie(HOME_URL);
                    NativeNotify.saveCookie(MainActivity.this, ck);
                    if (ck != null && !ck.trim().isEmpty()) {
                        NativeNotify.schedule(MainActivity.this);
                        NotifyService.start(MainActivity.this);
                    }
                }
            });
        }

        @JavascriptInterface
        public void downloadFile(final String url, final String name) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!isTrustedDownloadUrl(url)) {
                        Toast.makeText(MainActivity.this, "仅支持下载学习不通站内文件", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    enqueueNativeDownload(url, name == null || name.trim().isEmpty() ? "studyflow-file" : name.trim(), "", webView.getSettings().getUserAgentString());
                }
            });
        }
    }

    private boolean isTrustedDownloadUrl(String url) {
        try {
            Uri uri = Uri.parse(url);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
            if (!scheme.equals("https") && !scheme.equals("http")) return false;
            return host.equals("study.badhope.top") || host.equals("h5.study.badhope.top") || host.equals("s3.badhope.top") || host.endsWith(".study.badhope.top");
        } catch (Exception e) {
            return false;
        }
    }

    private void enqueueNativeDownload(String url, String name, String mimetype, String userAgent) {
        try {
            String safe = name == null ? "studyflow-file" : name.replaceAll("[\\\\/:*?\"<>|]+", "_");
            if (safe.length() > 120) safe = safe.substring(safe.length() - 120);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            if (mimetype != null && !mimetype.isEmpty()) req.setMimeType(mimetype);
            req.addRequestHeader("User-Agent", userAgent == null ? webView.getSettings().getUserAgentString() : userAgent);
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie == null || cookie.isEmpty()) cookie = CookieManager.getInstance().getCookie(HOME_URL);
            if (cookie != null) req.addRequestHeader("Cookie", cookie);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safe);
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            dm.enqueue(req);
            Toast.makeText(MainActivity.this, "开始下载：" + safe, Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(MainActivity.this, "下载失败，请用浏览器打开", Toast.LENGTH_SHORT).show();
        }
    }

    private boolean handleUrl(String url) {
        try {
            Uri uri = Uri.parse(url);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
            if (url.startsWith("file://") || url.startsWith("about:")) return false;
            if (host.equals("study.badhope.top") || host.equals("h5.study.badhope.top") || host.equals("preview.study.badhope.top")) {
                return false;
            }
            // 其它子域（PC / 管理后台 / 考试 / 文档 / 外部资源）交给系统浏览器
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            startActivity(intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_CODE) {
            if (fileCallback == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    result = new Uri[n];
                    for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == LOCATION_PERMISSION_CODE) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (geoCallback != null) {
                geoCallback.invoke(geoOrigin, granted, false);
                geoCallback = null;
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastBackAt < 2000) {
            super.onBackPressed();
        } else {
            lastBackAt = now;
            Toast.makeText(this, "再按一次退出学习不通", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
        NotifyService.start(this);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }
}
