"""Import a dated Instagram export, or sync the Drive exports to the live website."""

import argparse
from datetime import datetime, timedelta
import fcntl
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
from tempfile import NamedTemporaryFile, TemporaryDirectory
from zoneinfo import ZoneInfo

WEBSITE = Path(__file__).resolve().parents[1]
DATA = WEBSITE / "data"
SAVED_POSTS = ("your_instagram_activity", "saved", "saved_posts.json")
META_FOLDER = re.compile(r"meta-[\w-]+")
SCHEDULE_TIMEZONE = ZoneInfo("America/Vancouver")


def import_saved_posts(source, extractor, review=None):
    with TemporaryDirectory(prefix="instagram-recipes-") as temporary:
        activity = Path(temporary) / "your_instagram_activity"
        saved = activity / "saved"
        saved.mkdir(parents=True)
        with (saved / "saved_posts.json").open("wb") as output:
            subprocess.run(["rclone", "cat", source], stdout=output, check=True, timeout=120)
        batch = Path(temporary) / "batch"
        subprocess.run(
            [sys.executable, "recipes.py", str(activity), str(batch)],
            cwd=extractor, check=True, timeout=120,
        )
        subprocess.run(
            ["node", "scripts/import-recipes.mjs", str(batch)], cwd=WEBSITE, check=True, timeout=120,
        )
        if review is not None:
            review.parent.mkdir(mode=0o700, exist_ok=True)
            write_private(review, (batch / "Review.md").read_text())


def write_private(destination, contents):
    with NamedTemporaryFile(mode="w", dir=destination.parent, delete=False) as scratch:
        scratch.write(contents)
        temporary = Path(scratch.name)
    temporary.replace(destination)


def latest_weekly_slot(now):
    now = now.astimezone(SCHEDULE_TIMEZONE)
    tuesday = now - timedelta(days=(now.weekday() - 1) % 7)
    slot = tuesday.replace(hour=19, minute=0, second=0, microsecond=0)
    if slot > now:
        slot -= timedelta(days=7)
    return slot.isoformat()


def find_drive_exports(remote):
    listing = subprocess.check_output(
        ["rclone", "lsjson", f"{remote}:", "--recursive", "--files-only", "--no-mimetype",
         "--include", "/meta-*/**/your_instagram_activity/saved/saved_posts.json"],
        text=True, timeout=180,
    )
    exports = []
    for entry in json.loads(listing):
        parts = PurePosixPath(entry["Path"]).parts
        if len(parts) >= 5 and META_FOLDER.fullmatch(parts[0]) and parts[-3:] == SAVED_POSTS:
            exports.append(entry)

    folders = [PurePosixPath(entry["Path"]).parts[0] for entry in exports]
    if len(folders) != len(set(folders)):
        raise ValueError("A Meta export contains multiple Instagram saved-post files. Import it separately.")
    return sorted(exports, key=lambda entry: entry["ModTime"], reverse=True)


def publish_recipes(ssh_host):
    payload = subprocess.check_output(
        ["node", "scripts/export-recipe-import.cjs"], cwd=WEBSITE, timeout=60,
    )
    subprocess.run(
        ["/usr/bin/ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10",
         "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=2",
         ssh_host, "docker", "exec", "-i", "website", "node", "-"],
        input=payload, check=True, timeout=120,
    )


def sync_library(remote, extractor, ssh_host, weekly):
    DATA.mkdir(mode=0o700, exist_ok=True)
    with (DATA / "instagram-sync.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("An Instagram recipe sync is already running.", flush=True)
            return

        state_file = DATA / "instagram-sync-state.json"
        try:
            state = json.loads(state_file.read_text())
        except FileNotFoundError:
            state = {"exports": {}}

        slot = latest_weekly_slot(datetime.now(SCHEDULE_TIMEZONE))
        if weekly and state.get("completed_slot") == slot:
            return

        print(f"Instagram recipe sync started at {datetime.now(SCHEDULE_TIMEZONE).isoformat()}.", flush=True)
        exports = find_drive_exports(remote)
        if not exports:
            raise ValueError("No Instagram saved-post exports are visible in Drive.")

        destination = state["exports"].setdefault(remote, {})
        processed = 0
        for entry in exports:
            path = entry["Path"]
            fingerprint = [entry.get("ID"), entry["Size"], entry["ModTime"]]
            if destination.get(path) == fingerprint:
                continue
            folder = PurePosixPath(path).parts[0]
            print(f"Processing {folder}.", flush=True)
            import_saved_posts(f"{remote}:{path}", extractor, DATA / "instagram-reviews" / f"{folder}.md")
            destination[path] = fingerprint
            write_private(state_file, json.dumps(state, indent=2) + "\n")
            processed += 1

        print(f"Processed {processed} new or changed export(s). Uploading recipes.", flush=True)
        publish_recipes(ssh_host)
        state["completed_slot"] = slot
        write_private(state_file, json.dumps(state, indent=2) + "\n")
        print("Instagram Drive to website sync completed.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("folder", nargs="?", help="Dated Meta folder to import locally")
    mode.add_argument("--sync", action="store_true", help="Sync Drive to the live website now")
    mode.add_argument("--weekly", action="store_true", help="Sync if the latest Tuesday 7 p.m. slot is due")
    parser.add_argument("--remote", default="instagram")
    parser.add_argument("--extractor", type=Path, default=WEBSITE.parent / "instagram")
    parser.add_argument("--ssh-host", default="server", help="SSH alias for the live website server")
    args = parser.parse_args()
    if not re.fullmatch(r"[\w-]+", args.remote):
        parser.error("remote must be an rclone remote name, without a colon")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", args.ssh_host):
        parser.error("ssh-host must be a configured SSH alias or hostname")

    if args.sync or args.weekly:
        sync_library(args.remote, args.extractor, args.ssh_host, weekly=args.weekly)
        return

    if not META_FOLDER.fullmatch(args.folder):
        parser.error("folder must be a dated Meta folder name, without slashes")
    source = f"{args.remote}:{args.folder}"
    paths = subprocess.check_output(
        ["rclone", "lsf", source, "--recursive", "--files-only",
         "--include", "**/your_instagram_activity/saved/saved_posts.json"],
        text=True, timeout=120,
    ).splitlines()
    posts = [path for path in paths if PurePosixPath(path).parts[-3:] == SAVED_POSTS]
    if len(posts) != 1:
        parser.error(f"expected one Instagram saved-post file in {args.folder}; found {len(posts)}")
    import_saved_posts(f"{source}/{posts[0]}", args.extractor)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(f"Instagram recipe sync failed: {error}", file=sys.stderr)
        sys.exit(1)
