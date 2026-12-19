"""Unified image storage helper supporting local disk and AWS S3 / S3-compatible buckets."""
from pathlib import Path
from typing import Tuple

from app.core.config import settings


def _s3_creds() -> Tuple[str, str, str]:
    bucket = settings.S3_BUCKET_NAME or settings.S3_BUCKET
    access_key = settings.S3_ACCESS_KEY_ID or settings.S3_ACCESS_KEY
    secret_key = settings.S3_SECRET_ACCESS_KEY or settings.S3_SECRET_KEY
    return bucket, access_key, secret_key


def s3_is_configured() -> bool:
    bucket, access_key, secret_key = _s3_creds()
    return settings.STORAGE_BACKEND.strip().lower() == "s3" and bool(bucket and access_key and secret_key)


def save_image_bytes(filename: str, content: bytes, content_type: str) -> str:
    """Save validated image bytes to S3 (if configured) or local UPLOAD_DIR."""
    if s3_is_configured():
        import boto3
        from botocore.config import Config

        bucket, access_key, secret_key = _s3_creds()
        endpoint = settings.S3_ENDPOINT_URL or f"https://s3.{settings.S3_REGION}.amazonaws.com"
        s3 = boto3.client(
            "s3",
            region_name=settings.S3_REGION,
            endpoint_url=endpoint,
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            config=Config(signature_version="s3v4"),
        )
        object_key = f"produce/{filename}"
        s3.put_object(
            Bucket=bucket,
            Key=object_key,
            Body=content,
            ContentType=content_type,
        )
        return object_key

    dest_dir = Path(settings.UPLOAD_DIR)
    dest_dir.mkdir(parents=True, exist_ok=True)
    (dest_dir / filename).write_bytes(content)
    return f"/uploads/{filename}"


def resolve_image_url(image_ref: str) -> str:
    """Return a fresh presigned URL for S3 object keys, or pass through local/external URLs."""
    if not image_ref or not image_ref.startswith("produce/") or not s3_is_configured():
        return image_ref
    import boto3
    from botocore.config import Config

    bucket, access_key, secret_key = _s3_creds()
    endpoint = settings.S3_ENDPOINT_URL or f"https://s3.{settings.S3_REGION}.amazonaws.com"
    s3 = boto3.client(
        "s3",
        region_name=settings.S3_REGION,
        endpoint_url=endpoint,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        config=Config(signature_version="s3v4"),
    )
    return s3.generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket, "Key": image_ref},
        ExpiresIn=3600,
    )
