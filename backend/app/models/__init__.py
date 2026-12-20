"""SQLAlchemy models. Importing this package registers every table on Base.metadata."""

from app.models.audit import AuditLog, EmailOutbox
from app.models.auth import EmailToken, LoginEvent, RefreshToken, Session
from app.models.banned_word import BannedWord
from app.models.content import (
    Comment,
    ContainerMember,
    Content,
    ContentContainer,
    HiddenPost,
    Post,
    PostMedia,
    Reaction,
    Repost,
    SavedPost,
)
from app.models.groups import Group, GroupInvite, GroupJoinRequest
from app.models.legal import LegalAcceptance, LegalDocument
from app.models.link_preview import LinkPreview
from app.models.media import MediaFile
from app.models.messaging import Conversation, ConversationParticipant, Message
from app.models.notifications import Notification, NotificationPreference
from app.models.oauth import OAuthAccount, OAuthState
from app.models.pages import Page
from app.models.reels import Reel
from app.models.reports import ModerationAction, Report
from app.models.social import Block, Follow, Friendship
from app.models.stories import Story, StoryView
from app.models.user import Profile, TwoFactorBackupCode, User, UserSettings
from app.services.platform_settings import PlatformSetting

__all__ = [
    "UserTitle",
    "AuditLog",
    "BannedWord",
    "Comment",
    "Conversation",
    "ConversationParticipant",
    "ContainerMember",
    "Content",
    "ContentContainer",
    "HiddenPost",
    "Page",
    "ModerationAction",
    "Post",
    "PlatformSetting",
    "Report",
    "PostMedia",
    "Reaction",
    "Repost",
    "SavedPost",
    "Block",
    "EmailOutbox",
    "EmailToken",
    "Follow",
    "Group",
    "GroupInvite",
    "GroupJoinRequest",
    "Friendship",
    "LegalAcceptance",
    "LinkPreview",
    "LegalDocument",
    "LoginEvent",
    "MediaFile",
    "Message",
    "Notification",
    "OAuthAccount",
    "OAuthState",
    "NotificationPreference",
    "Profile",
    "Reel",
    "RefreshToken",
    "Session",
    "Story",
    "StoryView",
    "TrendSignal",
    "TwoFactorBackupCode",
    "User",
    "UserSettings",
    "UserTitle",
]
from app.models.titles import UserTitle
from app.models.trend import TrendSignal
