#!/usr/bin/env python3
"""Create or rotate the single local CRM account. Passwords never enter argv or logs."""
import argparse
import base64
import getpass
import hashlib
import json
import os
from pathlib import Path
import secrets
import stat
import tempfile


def record(login, password):
    if not (1 <= len(login) <= 64) or login != login.strip() or any(not c.isprintable() for c in login):
        raise ValueError("Логин: 1–64 печатных символа без пробелов по краям.")
    if not 15 <= len(password) <= 128:
        raise ValueError("Пароль: от 15 до 128 символов.")
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 600000, dklen=32)
    return dict(login=login, iterations=600000, salt=base64.b64encode(salt).decode(), hash=base64.b64encode(digest).decode())


def write(path, entry):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    old = path.stat() if path.exists() else None
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
        try:
            if old and os.name == "posix":
                if os.getuid() == 0: os.fchown(f.fileno(), old.st_uid, old.st_gid)
                os.fchmod(f.fileno(), stat.S_IMODE(old.st_mode) & 0o640)
            json.dump(entry, f, ensure_ascii=False)
            f.flush(); os.fsync(f.fileno())
        except BaseException:
            tmp.unlink(); raise
    try: os.replace(tmp, path)
    finally: tmp.unlink(missing_ok=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("path", nargs="?", type=Path, default=Path("config/account.json"))
    ap.add_argument("--replace", action="store_true", help="Сменить существующие реквизиты")
    args = ap.parse_args()
    if args.path.exists() and not args.replace: ap.exit(1, "Файл уже существует. Используйте --replace для смены пароля.\n")
    user = input("Логин владельца CRM: ").strip()
    pw = getpass.getpass("Пароль (15–128 символов, ввод скрыт): ")
    if pw != getpass.getpass("Повторите пароль: "): ap.exit(1, "Пароли не совпали.\n")
    try: entry=record(user,pw)
    except ValueError as e: ap.exit(1, str(e)+"\n")
    write(args.path,entry)
    print("Файл доступа сохранён. Чтобы применить изменения к запущенной CRM, перезапустите службу.")
