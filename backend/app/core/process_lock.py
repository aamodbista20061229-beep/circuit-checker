"""Single-process lock for SQLite database writer protection."""

import logging
import os
from pathlib import Path
import sys

logger = logging.getLogger("circuit_checker.process_lock")


class ProcessLockError(RuntimeError):
    """Raised when another backend process is already holding the SQLite lock."""


def get_lock_path_for_database_url(database_url: str) -> Path | None:
    """Derive lock file path from SQLite database URL, or None if in-memory/non-sqlite."""
    if not database_url.startswith("sqlite"):
        return None
    if ":memory:" in database_url:
        return None
    # Extract path
    cleaned = database_url
    if cleaned.startswith("sqlite:////"):
        path_str = "/" + cleaned[len("sqlite:////"):]
    elif cleaned.startswith("sqlite:///"):
        path_str = cleaned[len("sqlite:///"):]
    else:
        return None
    return Path(path_str + ".process.lock")


def acquire_process_lock(lock_file_path: Path) -> int | object:
    """Acquire an exclusive non-blocking lock on the specified lock file.

    Returns the file descriptor or handle which must be kept open.
    Raises ProcessLockError if the lock is held by another process.
    """
    lock_file_path.parent.mkdir(parents=True, exist_ok=True)

    if sys.platform != "win32":
        import fcntl

        fd = os.open(str(lock_file_path), os.O_CREAT | os.O_RDWR)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            logger.info("Acquired single-process file lock on %s", lock_file_path)
            return fd
        except (BlockingIOError, OSError) as exc:
            os.close(fd)
            raise ProcessLockError(
                f"Another process is holding lock on {lock_file_path}"
            ) from exc
    else:
        import msvcrt

        fd = os.open(str(lock_file_path), os.O_CREAT | os.O_RDWR)
        try:
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
            logger.info("Acquired Windows single-process file lock on %s", lock_file_path)
            return fd
        except (BlockingIOError, OSError) as exc:
            os.close(fd)
            raise ProcessLockError(
                f"Another process is holding lock on {lock_file_path}"
            ) from exc


def release_process_lock(lock_handle: int | object | None) -> None:
    """Release the process lock and close the file descriptor."""
    if lock_handle is None:
        return
    try:
        if isinstance(lock_handle, int):
            if sys.platform != "win32":
                import fcntl

                try:
                    fcntl.flock(lock_handle, fcntl.LOCK_UN)
                except Exception:
                    pass
            else:
                import msvcrt

                try:
                    msvcrt.locking(lock_handle, msvcrt.LK_UNLCK, 1)
                except Exception:
                    pass
            os.close(lock_handle)
            logger.info("Released single-process file lock.")
    except Exception as exc:
        logger.warning("Error releasing process lock handle: %s", exc)
