from pantau.catalog import Catalog, Record


def rec(mid, topic=2, kind="photo", t=100.0, label="person", **kw):
    return Record(message_id=mid, topic_id=topic, kind=kind, taken_at=t, label=label, **kw)


def test_add_get_roundtrip(tmp_path):
    c = Catalog(tmp_path / "r.db")
    r = rec(1, kind="video", size=10, duration=12.5, width=640, height=360, caption="cap")
    assert c.add([r]) == 1
    assert c.get(1) == r
    assert c.get(2) is None


def test_add_is_idempotent(tmp_path):
    c = Catalog(tmp_path / "r.db")
    c.add([rec(1)])
    c.add([rec(1)])
    assert c.count() == 1


def test_in_range_filters_topic_and_half_open_range(tmp_path):
    c = Catalog(tmp_path / "r.db")
    c.add([rec(1, t=150), rec(2, t=100), rec(3, t=200), rec(4, topic=3, t=120), rec(5, topic=None, t=130)])
    assert [r.message_id for r in c.in_range([2], 100, 200)] == [2, 1]
    assert c.in_range([], 0, 1000) == []


def test_latest_by_kind(tmp_path):
    c = Catalog(tmp_path / "r.db")
    c.add([rec(1, t=1), rec(2, t=3), rec(3, t=2), rec(4, t=9, kind="video"), rec(5, topic=9, t=10)])
    assert [r.message_id for r in c.latest([2], "photo", 2)] == [2, 3]


def test_topic_counts_includes_general_none(tmp_path):
    c = Catalog(tmp_path / "r.db")
    c.add([rec(1), rec(2), rec(3, topic=None)])
    assert c.topic_counts() == {2: 2, None: 1}


def test_delete_and_newest_oldest(tmp_path):
    c = Catalog(tmp_path / "r.db")
    assert c.newest_message_id() is None and c.oldest_taken_at() is None
    c.add([rec(1, t=50), rec(7, t=70), rec(3, t=30)])
    assert c.delete([7, 99]) == 1
    assert c.newest_message_id() == 3
    assert c.oldest_taken_at() == 30


def test_state_set_get_bump(tmp_path):
    c = Catalog(tmp_path / "r.db")
    assert c.get_state("x") is None
    c.set_state("x", "a")
    assert c.get_state("x") == "a"
    c.bump_state("skipped_non_bot")
    c.bump_state("skipped_non_bot")
    assert c.get_state("skipped_non_bot") == "2"


def test_clear_removes_records_and_state(tmp_path):
    c = Catalog(tmp_path / "r.db")
    c.add([rec(1)])
    c.set_state("chat_id", "5")
    c.clear()
    assert c.count() == 0
    assert c.get_state("chat_id") is None


def test_persists_across_instances(tmp_path):
    Catalog(tmp_path / "sub" / "r.db").add([rec(1)])
    assert Catalog(tmp_path / "sub" / "r.db").count() == 1


def test_revision_changes_on_every_write(tmp_path):
    c = Catalog(tmp_path / "r.db")
    seen = [c.revision]
    c.add([rec(1)])
    seen.append(c.revision)
    c.add([])
    assert c.revision == seen[-1]  # tidak ada tulisan, tidak berubah
    c.delete([1])
    seen.append(c.revision)
    c.delete([99])
    assert c.revision == seen[-1]
    c.clear()
    seen.append(c.revision)
    assert len(set(seen)) == 4
