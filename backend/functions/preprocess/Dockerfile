# Build context is backend/ (see DockerContext in template.yaml once wired in).
# UNTESTED: Docker is not installed on the dev machine yet. Build and run it before relying on it.
FROM public.ecr.aws/lambda/python:3.12

# Static FFmpeg build (provides ffmpeg and ffprobe). Pin a version before the final deploy.
RUN dnf install -y tar xz && \
    curl -fsSL https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz -o /tmp/ffmpeg.tar.xz && \
    mkdir /tmp/ffmpeg && tar -xJf /tmp/ffmpeg.tar.xz -C /tmp/ffmpeg --strip-components=1 && \
    mv /tmp/ffmpeg/ffmpeg /tmp/ffmpeg/ffprobe /usr/local/bin/ && \
    rm -rf /tmp/ffmpeg /tmp/ffmpeg.tar.xz && dnf clean all

# boto3 is already in the Lambda base image; this function needs no other packages.
COPY common ${LAMBDA_TASK_ROOT}/common
COPY schemas ${LAMBDA_TASK_ROOT}/schemas
COPY functions/__init__.py ${LAMBDA_TASK_ROOT}/functions/__init__.py
COPY functions/preprocess ${LAMBDA_TASK_ROOT}/functions/preprocess

CMD ["functions.preprocess.app.handler"]
