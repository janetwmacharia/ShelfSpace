import base64
import re
from datetime import datetime
from decimal import Decimal, InvalidOperation

import requests
from django.conf import settings


class DarajaSTKPushUnknownOutcome(RuntimeError):
    """The STK request was sent, but its outcome could not be confirmed."""


def get_daraja_base_url():
    environment = getattr(settings, "DARAJA_ENVIRONMENT", "sandbox").lower()
    if environment == "sandbox":
        return "https://sandbox.safaricom.co.ke"
    if environment == "production":
        return "https://api.safaricom.co.ke"
    raise ValueError("Invalid Daraja environment.")


def get_access_token():
    consumer_key = getattr(settings, "DARAJA_CONSUMER_KEY", "")
    consumer_secret = getattr(settings, "DARAJA_CONSUMER_SECRET", "")
    if not consumer_key or not consumer_secret:
        raise ValueError("Daraja Consumer Key or Consumer Secret is missing.")

    url = f"{get_daraja_base_url()}/oauth/v1/generate"
    try:
        response = requests.get(
            url,
            params={"grant_type": "client_credentials"},
            auth=(consumer_key, consumer_secret),
            timeout=30,
        )
        response.raise_for_status()
        data = response.json()
    except requests.RequestException as error:
        raise RuntimeError("Unable to connect to Safaricom Daraja for an access token.") from error

    access_token = data.get("access_token")
    if not access_token:
        raise RuntimeError("Safaricom did not return an access token.")
    return access_token


def generate_stk_password():
    shortcode = getattr(settings, "DARAJA_SHORTCODE", "")
    passkey = getattr(settings, "DARAJA_PASSKEY", "")
    if not shortcode or not passkey:
        raise ValueError("Daraja Shortcode or Passkey is missing.")
    timestamp = datetime.now().strftime("%Y%m%d%H%M%S")
    raw_password = f"{shortcode}{passkey}{timestamp}"
    password = base64.b64encode(raw_password.encode("utf-8")).decode("utf-8")
    return password, timestamp


def initiate_stk_push(phone, amount, account_reference, transaction_desc):
    phone = re.sub(r"\s+", "", str(phone))
    if phone.startswith("0") and len(phone) == 10:
        phone = "254" + phone[1:]
    elif phone.startswith("+254"):
        phone = phone[1:]
    if not re.fullmatch(r"254[17]\d{8}", phone):
        raise ValueError("Enter a valid Kenyan phone number.")

    try:
        amount = Decimal(str(amount))
    except (InvalidOperation, TypeError, ValueError) as error:
        raise ValueError("Invalid payment amount.") from error
    if not amount.is_finite() or amount != amount.to_integral_value() or amount < 1:
        raise ValueError("Amount must be a whole number of at least KSh 1.")
    amount = int(amount)

    shortcode = getattr(settings, "DARAJA_SHORTCODE", "")
    callback_url = getattr(settings, "DARAJA_CALLBACK_URL", "")
    if not shortcode or not callback_url:
        raise ValueError("Daraja shortcode or callback URL is missing.")
    if not callback_url.startswith("https://"):
        raise ValueError("The callback URL must use HTTPS.")

    password, timestamp = generate_stk_password()
    access_token = get_access_token()
    url = f"{get_daraja_base_url()}/mpesa/stkpush/v1/processrequest"
    payload = {
        "BusinessShortCode": shortcode,
        "Password": password,
        "Timestamp": timestamp,
        "TransactionType": "CustomerPayBillOnline",
        "Amount": amount,
        "PartyA": phone,
        "PartyB": shortcode,
        "PhoneNumber": phone,
        "CallBackURL": callback_url,
        "AccountReference": str(account_reference)[:12],
        "TransactionDesc": str(transaction_desc)[:13],
    }
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }

    try:
        response = requests.post(url, json=payload, headers=headers, timeout=30)
    except requests.RequestException as error:
        raise DarajaSTKPushUnknownOutcome(
            "Safaricom may have received the STK request, but its response was not received."
        ) from error

    # Once the POST has been sent, an HTTP error or invalid response can be
    # ambiguous; preserve the local payment for reconciliation.
    try:
        response.raise_for_status()
        return response.json()
    except (requests.RequestException, ValueError) as error:
        raise DarajaSTKPushUnknownOutcome(
            "Safaricom's STK response could not be interpreted; reconciliation is required."
        ) from error


def query_stk_push(checkout_request_id):
    if not checkout_request_id:
        raise ValueError("Checkout Request ID is required.")
    shortcode = getattr(settings, "DARAJA_SHORTCODE", "")
    if not shortcode:
        raise ValueError("Daraja shortcode is missing.")

    password, timestamp = generate_stk_password()
    access_token = get_access_token()
    url = f"{get_daraja_base_url()}/mpesa/stkpushquery/v1/query"
    payload = {
        "BusinessShortCode": shortcode,
        "Password": password,
        "Timestamp": timestamp,
        "CheckoutRequestID": checkout_request_id,
    }
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    try:
        response = requests.post(url, json=payload, headers=headers, timeout=30)
        response.raise_for_status()
        return response.json()
    except (requests.RequestException, ValueError) as error:
        raise RuntimeError("Unable to query the Safaricom STK transaction.") from error
