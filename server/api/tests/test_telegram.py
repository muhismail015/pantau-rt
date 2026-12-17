import json
from datetime import UTC, datetime
from types import SimpleNamespace as NS

from pantau.telegram import CONFIG_FILE, main, make_source_factory, to_incoming, topic_of


def message(**kw):
    base = dict(id=9, reply_to=None, photo=None, video=None, document=None, file=None,
                date=datetime(2026, 12, 17, 7, 0, tzinfo=UTC), message="cap")
    base.update(kw)
    return NS(**base)


def test_topic_of_forum_reply_header():
    assert topic_of(message(reply_to=NS(forum_topic=True, reply_to_top_id=None, reply_to_msg_id=4))) == 4
    assert topic_of(message(reply_to=NS(forum_topic=True, reply_to_top_id=5, reply_to_msg_id=77))) == 5
    assert topic_of(message()) is None
    assert topic_of(message(reply_to=NS(forum_topic=False, reply_to_top_id=None, reply_to_msg_id=4))) is None


def test_to_incoming_photo_video_text():
    file = NS(size=1234, duration=None, width=1280, height=720, mime_type="image/jpeg")
    p = to_incoming(message(photo=object(), file=file, reply_to=NS(forum_topic=True, reply_to_top_id=None, reply_to_msg_id=2)), True)
    assert (p.message_id, p.kind, p.topic_id, p.size, p.width, p.from_bot, p.caption) == (9, "photo", 2, 1234, 1280, True, "cap")
    assert p.taken_at == datetime(2026, 12, 17, 7, 0, tzinfo=UTC).timestamp()

    vfile = NS(size=5, duration=12.0, width=640, height=360, mime_type="video/mp4")
    v = to_incoming(message(video=object(), file=vfile), False)
    assert (v.kind, v.duration, v.from_bot) == ("video", 12.0, False)

    doc = to_incoming(message(document=object(), file=NS(size=1, duration=3, width=None, height=None, mime_type="video/mp4")), True)
    assert doc.kind == "video"

    t = to_incoming(message(message=None), True)
    assert t.kind is None and t.caption == ""


def test_source_factory_none_without_credentials_or_config(tmp_path):
    assert make_source_factory(None, None, tmp_path)() is None
    assert make_source_factory(12, "h", tmp_path)() is None  # belum login
    (tmp_path / CONFIG_FILE).write_text(json.dumps({"chat_id": -100, "title": "G"}))
    assert make_source_factory(12, "h", tmp_path)() is None  # config ada, sesi belum
    (tmp_path / "telegram.session").write_bytes(b"")
    assert make_source_factory(12, "h", tmp_path)() is not None


def test_login_refuses_without_credentials(tmp_path, monkeypatch, capsys):
    monkeypatch.delenv("TELEGRAM_API_ID", raising=False)
    monkeypatch.delenv("TELEGRAM_API_HASH", raising=False)
    monkeypatch.setenv("PANTAU_DATA_DIR", str(tmp_path))
    assert main(["login"]) == 2
    assert "Isi TELEGRAM_API_ID dan TELEGRAM_API_HASH di server/.env dulu" in capsys.readouterr().out


def test_login_refuses_when_configured(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("TELEGRAM_API_ID", "12")
    monkeypatch.setenv("TELEGRAM_API_HASH", "rahasia")
    monkeypatch.setenv("PANTAU_DATA_DIR", str(tmp_path))
    (tmp_path / CONFIG_FILE).write_text(json.dumps({"chat_id": -100, "title": "CCTV Rumah"}))
    assert main(["login"]) == 1
    out = capsys.readouterr().out
    assert "Sudah tersambung ke grup CCTV Rumah. Jalankan logout dulu kalau mau ganti." in out
    assert "rahasia" not in out


def test_unknown_command(capsys):
    assert main(["apa"]) == 2
