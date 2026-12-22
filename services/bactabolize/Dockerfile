FROM python:3.9-slim-bookworm@sha256:a02e9c5406c416c504d6c9a1a306ff4080c3173f1008d192f953bd20382a2d5c AS base

# Linux/amd64. Extract upstream packages without shipping Conda or build tools.
FROM base AS native
WORKDIR /build
ADD --checksum=sha256:03c8c42f9caca6233ba21e83c955b99f910564ff2572f2c4739e1af2b77f7931 https://conda.anaconda.org/bioconda/linux-64/blast-2.16.0-h66d330f_5.tar.bz2 blast.tar.bz2
ADD --checksum=sha256:1211d9f01128f141154cb4616aa5b15890afc26699767886f6655cabfd67ec06 https://conda.anaconda.org/bioconda/linux-64/prodigal-2.6.3-h577a1d6_11.tar.bz2 prodigal.tar.bz2
ADD --checksum=sha256:bf860c2afad96c35a78dd2775c12b3531fdfa6c418dc1d409a93503fe3b073d2 https://conda.anaconda.org/kelwyres/noarch/bactabolize-1.0.6-py_0.conda bactabolize.conda
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get update -qq \
    && apt-get install -y --no-install-recommends binutils libarchive-tools libgomp1 libexpat1

# Keep the official Python modules and only the executables used by draft_model.
RUN mkdir -p /out/lib/ncbi-blast+ /out/bin \
    && bsdtar -xOf bactabolize.conda 'pkg-*.tar.zst' | bsdtar -xf - -C /out \
        --exclude 'site-packages/bactabolize/data/test_data' \
        --exclude 'site-packages/bactabolize/data/helper_scripts' site-packages \
    && bsdtar -xf blast.tar.bz2 bin/blastp bin/blastn bin/makeblastdb lib/ncbi-blast+ \
    && bsdtar -xf prodigal.tar.bz2 bin/prodigal \
    && cp bin/* /out/bin/ \
    && ldd bin/* | awk '$3 ~ /ncbi-blast/ {print $3}' | xargs realpath | sort -u | xargs cp -t /out/lib/ncbi-blast+ \
    && strip --strip-unneeded /out/bin/* /out/lib/ncbi-blast+/*.so \
    && cp -L /usr/lib/x86_64-linux-gnu/libgomp.so.1 /usr/lib/x86_64-linux-gnu/libexpat.so.1 /out/lib/ \
    && ln -s /usr/lib/x86_64-linux-gnu/libsqlite3.so.0 /out/lib/libsqlite3.so \
    && printf '#!/bin/sh\nexec python -m bactabolize "$@"\n' > /out/bin/bactabolize \
    && chmod 755 /out/bin/bactabolize

FROM base AS wheels
WORKDIR /build
COPY environment-linux-64.lock requirements.txt ./
RUN --mount=type=cache,target=/root/.cache/pip \
    python -m pip install --disable-pip-version-check --only-binary=:all: --no-deps --no-compile \
        --require-hashes --target=/wheels -r environment-linux-64.lock -r requirements.txt \
    && find /wheels -type d \( -name tests -o -name __pycache__ \) -prune -exec rm -rf {} +

FROM base AS service
ENV PATH="/opt/runtime/bin:$PATH" \
    LD_LIBRARY_PATH=/opt/runtime/lib \
    PYTHONPATH=/opt/runtime/site-packages \
    HOME=/tmp \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    BACTABOLIZE_JOB_TIMEOUT_SECONDS=1800 \
    BACTABOLIZE_UPLOAD_LIMIT_BYTES=67108864

COPY --from=wheels /wheels/ /opt/runtime/site-packages/
COPY --from=native /out/ /opt/runtime/
WORKDIR /opt/service
COPY main.py preparation.py ./
USER 65534:65534
RUN --mount=type=tmpfs,target=/tmp \
    blastp -version && blastn -version && makeblastdb -version && prodigal -v \
    && bactabolize --version && python -c "import main, uvicorn, python_multipart"

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3).close()"]

# A single process shares one build lock across all requests.
CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
