"""Private Urvoic image storage inside the configured Cloudflare R2 bucket."""

import base64
import binascii
from functools import lru_cache
import hmac
import os
import re
from uuid import uuid4

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError


R2_SETTINGS = ('R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME')
OBJECT_REFERENCE = re.compile(r'r2:(urvoic/media/[a-f0-9]{32}\.jpg)')


class MediaStorageError(RuntimeError):
    pass


@lru_cache(maxsize=1)
def _client(account_id, access_key, secret_key):
    return boto3.client(
        's3', endpoint_url=f'https://{account_id}.r2.cloudflarestorage.com',
        aws_access_key_id=access_key, aws_secret_access_key=secret_key,
        region_name='auto', config=Config(connect_timeout=3, read_timeout=5, retries={'total_max_attempts': 2}),
    )


def _bucket():
    account, access_key, secret_key, bucket = (os.getenv(key) for key in R2_SETTINGS)
    if not any((account, access_key, secret_key, bucket)):
        return None, None
    if not all((account, access_key, secret_key, bucket)) or not re.fullmatch(r'[a-f0-9]{32}', account):
        raise MediaStorageError('Cloudflare R2 configuration is incomplete')
    return _client(account, access_key, secret_key), bucket


def _encryption_headers():
    configured_key = os.getenv('R2_MEDIA_ENCRYPTION_KEY')
    if configured_key is None:
        app_secret = os.getenv('SECRET_KEY')
        if not app_secret:
            raise MediaStorageError('Urvoic R2 encryption requires a stable server secret')
        key = hmac.digest(app_secret.encode('utf-8'), b'urvoic-r2-sse-c-v1', 'sha256')
    else:
        try:
            key = base64.b64decode(configured_key, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise MediaStorageError('Urvoic R2 encryption key is invalid') from exc
    if len(key) != 32:
        raise MediaStorageError('Urvoic R2 encryption requires a 32-byte key')
    return {'SSECustomerAlgorithm': 'AES256', 'SSECustomerKey': key}


def store_photo(photo):
    if not photo:
        return photo
    client, bucket = _bucket()
    if client is None:
        return photo
    key = f'urvoic/media/{uuid4().hex}.jpg'
    try:
        client.put_object(Bucket=bucket, Key=key, Body=base64.b64decode(photo.split(',', 1)[1]),
                          ContentType='image/jpeg', **_encryption_headers())
    except (BotoCoreError, ClientError) as exc:
        raise MediaStorageError('Cloudflare R2 write failed') from exc
    return f'r2:{key}'


def read_photo(reference):
    match = OBJECT_REFERENCE.fullmatch(reference)
    if not match:
        return None
    client, bucket = _bucket()
    if client is None:
        raise MediaStorageError('Cloudflare R2 is unavailable')
    try:
        body = client.get_object(Bucket=bucket, Key=match[1], **_encryption_headers())['Body']
        try:
            return body.read()
        finally:
            body.close()
    except ClientError as exc:
        if exc.response['Error']['Code'] in ('NoSuchKey', '404'):
            return None
        raise MediaStorageError('Cloudflare R2 read failed') from exc
    except BotoCoreError as exc:
        raise MediaStorageError('Cloudflare R2 read failed') from exc


def delete_photo(reference):
    match = OBJECT_REFERENCE.fullmatch(reference or '')
    if not match:
        return
    client, bucket = _bucket()
    if client is None:
        raise MediaStorageError('Cloudflare R2 is unavailable')
    try:
        client.delete_object(Bucket=bucket, Key=match[1])
    except (BotoCoreError, ClientError) as exc:
        raise MediaStorageError('Cloudflare R2 delete failed') from exc
