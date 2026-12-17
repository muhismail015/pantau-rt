"""Pemeriksaan admin yang dipakai bersama router Kelola."""

from __future__ import annotations

from collections.abc import Callable

from fastapi import HTTPException, Request

from pantau.identity import AuthFailure, Identity, Viewer


def admin_dependency(identity: Identity) -> Callable[[Request], Viewer]:
    def require_admin(request: Request) -> Viewer:
        if not identity.enabled:
            raise HTTPException(503, "Login belum dipasang di server")
        try:
            viewer = identity.viewer_from_header(request.headers.get("authorization"))
        except AuthFailure as e:
            raise HTTPException(e.status, e.message) from None
        if viewer is None:
            raise HTTPException(401, "Silakan masuk dulu")
        if not viewer.is_admin:
            raise HTTPException(403, "Halaman ini khusus admin")
        return viewer

    return require_admin
