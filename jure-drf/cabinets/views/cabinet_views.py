from django.shortcuts import get_object_or_404
from rest_framework import response, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated

from core.downloads import serve_file_field
from core.utils import get_user_cabinet

from ..models import Cabinet
from ..serializers import CabinetSerializer


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def my_cabinet(request):
    """
    Get or update the current user's cabinet (for cabinet owners/members).
    
    GET  /api/v1/cabinets/me/ - Get cabinet profile
    PATCH /api/v1/cabinets/me/ - Update cabinet (logo, trade_name, etc.)
    
    Use multipart/form-data for PATCH when uploading a new logo.
    """
    cabinet = get_user_cabinet(request.user)
    if not cabinet:
        return response.Response(
            {'detail': 'You do not belong to a cabinet.'},
            status=status.HTTP_404_NOT_FOUND
        )
    
    # Only cabinet owners can update
    if request.method == 'PATCH' and cabinet.owner_id != request.user.id:
        return response.Response(
            {'detail': 'Only the cabinet owner can update the cabinet profile.'},
            status=status.HTTP_403_FORBIDDEN
        )
    
    if request.method == 'GET':
        serializer = CabinetSerializer(cabinet, context={'request': request})
        return response.Response(serializer.data)
    
    # PATCH
    serializer = CabinetSerializer(cabinet, data=request.data, partial=True, context={'request': request})
    serializer.is_valid(raise_exception=True)
    serializer.save()
    cabinet.refresh_from_db()
    return response.Response(CabinetSerializer(cabinet, context={'request': request}).data)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def cabinet_logo_download(request, pk):
    """Stream the firm logo. Visible to members of that cabinet."""
    cabinet = get_object_or_404(Cabinet, pk=pk)
    mine = get_user_cabinet(request.user)
    if not request.user.is_staff and (mine is None or mine.id != cabinet.id):
        return response.Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    return serve_file_field(request, cabinet.logo)
