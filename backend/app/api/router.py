"""Top-level /api/v1 router aggregator."""

from fastapi import APIRouter

from app.api.agent import agent_router
from app.api.auth import auth_router
from app.api.health import v1_health_router
from app.api.invitations import invitations_router
from app.api.projects import projects_router
from app.api.sessions import sessions_router
from app.api.simulation import simulation_router
from app.api.workspaces import workspaces_router


def build_api_v1_router() -> APIRouter:
    """Construct the versioned v1 API router."""
    router = APIRouter()
    router.include_router(v1_health_router)
    router.include_router(auth_router)
    router.include_router(sessions_router)
    router.include_router(invitations_router)
    router.include_router(workspaces_router)
    router.include_router(projects_router)
    router.include_router(simulation_router)
    router.include_router(agent_router)
    return router
