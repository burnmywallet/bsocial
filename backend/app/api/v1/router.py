"""API v1 router."""

from fastapi import APIRouter

from app.api.v1.endpoints import (
    account,
    admin,
    admin_containers,
    admin_content,
    admin_dashboard,
    admin_titles,
    admin_trend,
    admin_words,
    auth,
    content,
    facebook,
    friends,
    groups,
    health,
    legal,
    links,
    media,
    messaging,
    notifications,
    pages,
    public_config,
    realtime,
    reels,
    reports,
    search,
    stickers,
    stories,
    titles,
    users,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(public_config.router)
api_router.include_router(legal.router)
api_router.include_router(auth.router)
api_router.include_router(facebook.router)
api_router.include_router(account.router)
api_router.include_router(titles.router)
api_router.include_router(users.router)
api_router.include_router(media.router)
api_router.include_router(content.router)
api_router.include_router(links.router)
api_router.include_router(friends.router)
api_router.include_router(groups.router)
api_router.include_router(pages.router)
api_router.include_router(reports.router)
api_router.include_router(notifications.router)
api_router.include_router(stories.router)
api_router.include_router(reels.router)
api_router.include_router(stickers.router)
api_router.include_router(search.router)
api_router.include_router(messaging.router)
api_router.include_router(realtime.router)
api_router.include_router(admin.router)
api_router.include_router(admin_trend.router)
api_router.include_router(admin_words.router)
api_router.include_router(admin_content.router)
api_router.include_router(admin_containers.router)
api_router.include_router(admin_titles.router)
api_router.include_router(admin_dashboard.router)
