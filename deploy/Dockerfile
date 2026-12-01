FROM python:3.12-slim@sha256:b18b261e1b4974b4f321451ad5251ded85abb22c2b8b262da527dda1d031ab30
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 JOINNOW_DB=/data/joinnow.sqlite3
WORKDIR /app
RUN groupadd -g 10001 joinnow && useradd -u 10001 -g joinnow -s /usr/sbin/nologin joinnow && mkdir /data && chown joinnow:joinnow /data
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY app/*.py app/schema.sql app/schema_postgres.sql app/districts.json ./
COPY app/static ./static
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=45s CMD python -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8000')+'/readyz',timeout=3)"
CMD ["python","cloud_start.py"]
