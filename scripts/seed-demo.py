#!/usr/bin/env python3
"""本地演示数据种子脚本（幂等）：部门 / 分类 / 图片 / 视频 / 学员 / 课程。

前提：PlayEdu API 已在 http://127.0.0.1:9898 运行，S3（9000）已配置。
用法：python3 scripts/seed-demo.py
"""
import json
import os
import subprocess
import sys
import time

import requests
from PIL import Image, ImageDraw, ImageFont

API = os.environ.get("PLAYEDU_API", "http://127.0.0.1:9898")
MEDIA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".local", "demo-media")
MEDIA_DIR = os.path.abspath(MEDIA_DIR)
FONT = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc"


def font(size):
    try:
        return ImageFont.truetype(FONT, size)
    except Exception:
        return ImageFont.load_default()


def make_cover(path, title, subtitle, c1, c2, size=(640, 360), text_size=44):
    w, h = size
    img = Image.new("RGB", (w, h), c1)
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / max(1, h - 1)
        col = tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3))
        d.line([(0, y), (w, y)], fill=col)
    # 柔和装饰圆
    d.ellipse([w - 190, -80, w + 60, 170], fill=None, outline=(255, 255, 255))
    f1 = font(text_size)
    for dx, dy in [(1, 1), (-1, 1), (1, -1), (-1, -1)]:
        d.text((w / 2 + dx, h / 2 - 18 + dy), title, font=f1, fill=(20, 30, 60), anchor="mm")
    d.text((w / 2, h / 2 - 18), title, font=f1, fill=(255, 255, 255), anchor="mm")
    if subtitle:
        d.text((w / 2, h / 2 + 44), subtitle, font=font(20), fill=(235, 240, 250), anchor="mm")
    img.save(path)


def make_avatar(path, ch="张", bg=(52, 120, 246)):
    img = Image.new("RGB", (240, 240), bg)
    d = ImageDraw.Draw(img)
    f = font(110)
    d.text((120, 112), ch, font=f, fill=(255, 255, 255), anchor="mm")
    img.save(path)


def make_video(path, title, subtitle, seconds, c1, c2):
    if os.path.exists(path) and os.path.getsize(path) > 10000:
        return
    vf = (
        f"gradients=s=1280x720:c0=0x{c1}:c1=0x{c2}:d={seconds}:speed=0.02,"
        f"drawtext=fontfile={FONT}:text='{title}':fontcolor=white:fontsize=76:x=(w-text_w)/2:y=(h-text_h)/2-70,"
        f"drawtext=fontfile={FONT}:text='{subtitle}':fontcolor=white@0.88:fontsize=36:x=(w-text_w)/2:y=(h-text_h)/2+40,"
        f"fade=t=in:st=0:d=0.6,fade=t=out:st={seconds - 0.8}:d=0.6,format=yuv420p"
    )
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi",
        "-i", f"gradients=s=1280x720:c0=0x{c1}:c1=0x{c2}:d={seconds}:speed=0.02",
        "-vf", ",".join(vf.split(",")[1:]),
        "-t", str(seconds), "-c:v", "libx264", "-preset", "veryfast", "-crf", "28",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", path,
    ]
    subprocess.run(cmd, check=True)


def flatten_groups(groups):
    out = []
    if isinstance(groups, dict):
        for v in groups.values():
            out.extend(v if isinstance(v, list) else [])
    elif isinstance(groups, list):
        out.extend(groups)
    return out


class Api:
    def __init__(self):
        self.s = requests.Session()
        self.token = None

    def login_admin(self):
        r = self.s.post(f"{API}/backend/v1/auth/login", json={"email": "admin@playedu.xyz", "password": "playedu"})
        data = r.json()
        if data.get("code") != 0:
            raise SystemExit(f"管理员登录失败: {data}")
        self.token = data["data"]["token"]
        self.s.headers["Authorization"] = f"Bearer {self.token}"

    def get(self, path, **kw):
        r = self.s.get(f"{API}{path}", **kw)
        j = r.json()
        if j.get("code") != 0:
            raise RuntimeError(f"GET {path} -> {j}")
        return j.get("data")

    def post(self, path, **kw):
        r = self.s.post(f"{API}{path}", **kw)
        j = r.json()
        if j.get("code") != 0:
            raise RuntimeError(f"POST {path} -> {j}")
        return j.get("data")

    def put(self, path, **kw):
        r = self.s.put(f"{API}{path}", **kw)
        j = r.json()
        if j.get("code") != 0:
            raise RuntimeError(f"PUT {path} -> {j}")
        return j.get("data")

    def upload_image(self, path, name):
        with open(path, "rb") as f:
            files = {"file": (os.path.basename(path), f, "image/png")}
            data = self.post("/backend/v1/upload/minio", files=files, data={"category_ids": ""})
        print(f"  上传图片 {name}: resource id={data['id']}")
        return data["id"]

    def upload_video(self, path, name, duration, category_ids=""):
        size = os.path.getsize(path)
        ext = "mp4"
        uid = self.get("/backend/v1/upload/minio/upload-id", params={"extension": ext})
        upload_id, filename = uid["upload_id"], uid["filename"]
        pres = self.get("/backend/v1/upload/minio/pre-sign-url", params={
            "upload_id": upload_id, "filename": filename, "part_number": 1})
        with open(path, "rb") as f:
            r = requests.put(pres["url"], data=f.read(), headers={"Content-Type": "video/mp4"})
        if r.status_code not in (200, 201):
            raise RuntimeError(f"上传分片失败 {r.status_code}: {r.text[:200]}")
        etag = r.headers.get("ETag", "").strip('"')
        self.post("/backend/v1/upload/minio/merge-file", json={
            "filename": filename, "upload_id": upload_id,
            "original_filename": os.path.basename(path), "size": size, "duration": duration,
            "extension": ext, "category_ids": category_ids, "poster": "",
        })
        listed = self.get("/backend/v1/resource/index", params={"type": "VIDEO", "page": 1, "size": 100}) or {}
        rows = (listed.get("result") or {}).get("data", [])
        hit = [r for r in rows if r.get("path") == filename]
        if not hit:
            raise RuntimeError(f"视频上传后未找到资源记录: {filename}")
        rid = hit[0]["id"]
        print(f"  上传视频 {name}: resource id={rid} path={filename} etag={etag[:8]}")
        return rid


def main():
    os.makedirs(MEDIA_DIR, exist_ok=True)
    api = Api()
    api.login_admin()

    # 1. S3 + 站点配置
    api.put("/backend/v1/app-config", json={"data": {
        "s3.access_key": "S3RVER", "s3.secret_key": "S3RVER", "s3.bucket": "playedu",
        "s3.region": "us-east-1", "s3.endpoint": "http://127.0.0.1:9000",
        "system.name": "学习不通 · AI 学习工作台",
        "system.pc_url": "http://study.localhost:8088",
        "system.h5_url": "http://h5.study.localhost:8088",
    }})
    print("已写入 S3 与站点配置")

    # 2. 部门
    def load_deps():
        data = api.get("/backend/v1/department/index") or {}
        return {d["name"]: d["id"] for d in flatten_groups(data.get("departments", {}))}

    deps = load_deps()
    for idx, name in enumerate(["计算机学院", "经济管理学院"]):
        if name not in deps:
            api.post("/backend/v1/department/create", json={"name": name, "parent_id": 0, "sort": idx})
            print(f"  新建部门 {name}")
    deps = load_deps()
    print("部门:", deps)

    # 3. 资源分类
    def load_cats():
        data = api.get("/backend/v1/resource-category/index") or {}
        return {c["name"]: c["id"] for c in flatten_groups(data.get("categories", {}))}

    for idx, name in enumerate(["编程开发", "通识教育"]):
        if name not in load_cats():
            api.post("/backend/v1/resource-category/create", json={"name": name, "parent_id": 0, "sort": idx})
    cats = load_cats()
    print("分类:", cats)

    # 4. 图片与视频素材
    img_paths = {
        "thumb1": os.path.join(MEDIA_DIR, "cover-python.png"),
        "thumb2": os.path.join(MEDIA_DIR, "cover-english.png"),
        "avatar": os.path.join(MEDIA_DIR, "avatar.png"),
        "logo": os.path.join(MEDIA_DIR, "logo.png"),
    }
    make_cover(img_paths["thumb1"], "Python 程序设计基础", "编程开发 · 线上课", (22, 62, 132), (28, 128, 186))
    make_cover(img_paths["thumb2"], "大学英语四级冲刺", "通识教育 · 线上课", (120, 44, 44), (188, 96, 48))
    make_avatar(img_paths["avatar"], "张", (40, 110, 220))
    make_avatar(img_paths["logo"], "学", (16, 130, 108))
    r_thumbs = [api.upload_image(img_paths["thumb1"], "thumb1"), api.upload_image(img_paths["thumb2"], "thumb2")]
    r_avatar = api.upload_image(img_paths["avatar"], "avatar")

    v1 = os.path.join(MEDIA_DIR, "demo-python.mp4")
    v2 = os.path.join(MEDIA_DIR, "demo-english.mp4")
    make_video(v1, "Python 程序设计基础", "第一章 · 课程导学", 15, "0f3d91", "2a9df4")
    make_video(v2, "大学英语四级冲刺", "写作 · 翻译 · 听力", 12, "7a1f1f", "e07b39")
    r_v1 = api.upload_video(v1, "demo-python", 15)
    r_v2 = api.upload_video(v2, "demo-english", 12)

    # 5. 学员
    students = [
        ("张三", "zhangsan@example.com", "计算机学院"),
        ("李四", "lisi@example.com", "计算机学院"),
        ("王五", "wangwu@example.com", "经济管理学院"),
    ]
    for name, email, dep in students:
        existing = api.get("/backend/v1/user/index", params={"page": 1, "size": 100, "keywords": email}) or {}
        rows = existing.get("data", []) if isinstance(existing, dict) else []
        hit = [u for u in rows if u.get("email") == email]
        if not hit:
            api.post("/backend/v1/user/create", json={
                "email": email, "name": name, "avatar": r_avatar, "password": "student123",
                "id_card": "", "dep_ids": [deps[dep]],
            })
            print(f"  新建学员 {name} <{email}>")
        else:
            print(f"  学员已存在 {name}")

    # 6. 课程
    courses = api.get("/backend/v1/course/index", params={"page": 1, "size": 100})
    rows = courses.get("data", []) if isinstance(courses, dict) else (courses or [])
    titles = {c["title"] for c in rows}
    if "Python 程序设计基础" not in titles:
        api.post("/backend/v1/course/create", json={
            "title": "Python 程序设计基础", "thumb": r_thumbs[0],
            "short_desc": "从零认识 Python：环境、语法与第一个程序。",
            "is_show": 1, "is_required": 1,
            "dep_ids": [deps["计算机学院"]], "category_ids": [cats["编程开发"]],
            "chapters": [{"name": "第一章 认识 Python", "hours": [
                {"name": "1.1 课程导学", "type": "VIDEO", "duration": 15, "rid": r_v1}]}],
            "hours": [], "attachments": [],
        })
        print("  新建课程 Python 程序设计基础")
    if "大学英语四级冲刺" not in titles:
        api.post("/backend/v1/course/create", json={
            "title": "大学英语四级冲刺", "thumb": r_thumbs[1],
            "short_desc": "写作、翻译、听力高频考点串讲。",
            "is_show": 1, "is_required": 0,
            "dep_ids": [deps["计算机学院"], deps["经济管理学院"]], "category_ids": [cats["通识教育"]],
            "chapters": [{"name": "第一章 四级写作", "hours": [
                {"name": "1.1 写作框架速讲", "type": "VIDEO", "duration": 12, "rid": r_v2}]}],
            "hours": [], "attachments": [],
        })
        print("  新建课程 大学英语四级冲刺")

    courses = api.get("/backend/v1/course/index", params={"page": 1, "size": 100})
    rows = courses.get("data", []) if isinstance(courses, dict) else (courses or [])
    print("\n=== 种子数据就绪 ===")
    for c in rows:
        print(f"  课程 id={c['id']} 《{c['title']}》 课时数={c.get('class_hour')}")
    print(f"  视频资源 id={r_v1}, {r_v2}；图片资源 id={r_thumbs[0]}, {r_thumbs[1]}；头像 id={r_avatar}")


if __name__ == "__main__":
    main()
