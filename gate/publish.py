"""Byte-checked publication, also executable on the receiving Tokyo host."""
import json
import os
from pathlib import Path
import sys


def publish(target, payload, expected_size):
    if len(payload) != expected_size:
        raise OSError("接收字节数与发送字节数不一致")
    temporary = target.with_suffix(".tmp")
    stream = temporary.open("xb")
    try:
        with stream:
            stream.write(payload)
            stream.flush()
            os.fsync(stream.fileno())
            if temporary.stat().st_size != expected_size:
                raise OSError("临时文件字节数与任务书不一致")
        if target.exists():
            raise FileExistsError(f"投递文件已存在：{target}")
        temporary.rename(target)
    except BaseException:
        temporary.unlink(missing_ok=True)
        raise


if __name__ == "__main__":
    destination, size, log_path, ticket = sys.argv[1:]
    target = Path(destination)
    published = False
    try:
        with Path(log_path).open("a", encoding="utf-8") as log:
            publish(target, sys.stdin.buffer.read(), int(size))
            published = True
            log.write(json.dumps({"ticket_no": ticket, "path": destination,
                                  "bytes": int(size)}, ensure_ascii=False) + "\n")
    except OSError as error:
        if published:
            sys.exit(f"任务书已发布，但投递记录写入失败：{error}。请先核对，勿重投。")
        sys.exit(f"任务书发布失败：{error}")
