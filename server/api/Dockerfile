FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PANTAU_DATA_DIR=/data
WORKDIR /app

COPY pyproject.toml ./
COPY pantau ./pantau
RUN pip install --no-cache-dir . \
    && useradd --system --uid 10001 pantau \
    && mkdir -p /data && chown pantau /data

USER pantau
EXPOSE 8000
CMD ["uvicorn", "pantau.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
