
from django.contrib.auth import authenticate, login
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_POST
from inventory.models import Vendor

@require_POST
@csrf_protect
def login_view(request):
    username = request.POST.get("username")
    password = request.POST.get("password")

    if not username or not password:
        return JsonResponse(
            {"detail": "Username and password are required."},
            status=400
        )

    user = authenticate(
        request,
        username=username,
        password=password
    )

    if user is None:
        return JsonResponse(
            {"detail": "Invalid username or password."},
            status=401
        )

    if not user.is_active:
        return JsonResponse(
            {"detail": "This account is inactive."},
            status=403
        )

    login(request, user)

    return JsonResponse({
        "detail": "Login successful.",
        "user": {
            "id": user.id,
            "username": user.username,
            "role": user.role,
        }
    })

from django.http import JsonResponse


def current_user_view(request):
    if not request.user.is_authenticated:
        return JsonResponse(
            {"detail": "Authentication required."},
            status=401
        )

    user = request.user

    response_data = {
        "id": user.id,
        "username": user.username,
        "role": user.role,
        "member_since": user.date_joined.isoformat(),
    }

    if user.role == "VENDOR":
        try:
            vendor = user.vendor_profile

            response_data["vendor"] = {
                "business_name": vendor.business_name,
                "business_phone": vendor.business_phone,
                "business_email": vendor.business_email,
                "business_address": vendor.business_address,
                "is_active": vendor.is_active,
                "profile_created_at": vendor.created_at.isoformat(),
            }

        except Vendor.DoesNotExist:
            response_data["vendor"] = None

    return JsonResponse(response_data)

