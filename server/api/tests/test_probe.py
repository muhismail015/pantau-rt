from pantau.probe import guess_sub_urls, probe_url


def test_guess_dahua():
    assert guess_sub_urls("rtsp://u:p@h:554/cam/realmonitor?channel=0&subtype=0") == [
        "rtsp://u:p@h:554/cam/realmonitor?channel=0&subtype=1"
    ]


def test_guess_hikvision():
    assert guess_sub_urls("rtsp://u:p@h:554/Streaming/Channels/101") == ["rtsp://u:p@h:554/Streaming/Channels/102"]


def test_guess_onvif():
    assert guess_sub_urls("rtsp://u:p@h:554/onvif1") == ["rtsp://u:p@h:554/onvif2"]


def test_guess_unknown():
    assert guess_sub_urls("rtsp://h/live") == []


def test_probe_unreachable_hides_password():
    r = probe_url("rtsp://admin:SECRETPW@127.0.0.1:1/x", timeout_s=2)
    assert r.ok is False and "SECRETPW" not in (r.error or "")
