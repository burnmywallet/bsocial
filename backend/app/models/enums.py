"""Enumerations shared by models, schemas and services."""

from __future__ import annotations

import enum


class StrEnum(str, enum.Enum):
    def __str__(self) -> str:  # pragma: no cover - convenience
        return str(self.value)


class UserRole(StrEnum):
    USER = "user"
    MODERATOR = "moderator"
    ADMIN = "admin"
    # The owner's own role: everything an admin can do, plus the switches an admin must
    # not be able to flip for themselves - roles, trend, platform settings.
    SUPER_ADMIN = "super_admin"


class UserStatus(StrEnum):
    ACTIVE = "active"
    SUSPENDED = "suspended"
    BANNED = "banned"
    DEACTIVATED = "deactivated"
    DELETED = "deleted"


class ProfileVisibility(StrEnum):
    PUBLIC = "public"
    PRIVATE = "private"


class AudienceVisibility(StrEnum):
    PUBLIC = "public"
    FOLLOWERS = "followers"
    PRIVATE = "private"


class VerificationStatus(StrEnum):
    NONE = "none"
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class FollowStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"


class ConversationKind(StrEnum):
    DIRECT = "direct"
    GROUP = "group"


class MessageRequestStatus(StrEnum):
    ACCEPTED = "accepted"
    REQUESTED = "requested"
    DECLINED = "declined"


class ParticipantRole(StrEnum):
    MEMBER = "member"
    ADMIN = "admin"
    OWNER = "owner"


class NotificationType(StrEnum):
    REACTION = "reaction"
    COMMENT = "comment"
    REPLY = "reply"
    FOLLOW = "follow"
    FRIEND_REQUEST = "friend_request"
    FRIEND_ACCEPTED = "friend_accepted"
    MESSAGE = "message"
    MODERATION = "moderation"


class FriendshipStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    DECLINED = "declined"


class OAuthProvider(StrEnum):
    FACEBOOK = "facebook"


class EmailTokenPurpose(StrEnum):
    VERIFY_EMAIL = "verify_email"
    RESET_PASSWORD = "reset_password"


class MediaKind(StrEnum):
    AVATAR = "avatar"
    COVER = "cover"
    ATTACHMENT = "attachment"


class MediaVisibility(StrEnum):
    PUBLIC = "public"
    PRIVATE = "private"


class GroupPrivacy(StrEnum):
    PUBLIC = "public"
    PRIVATE = "private"


class GroupJoinStatus(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    DECLINED = "declined"


class PageCategory(StrEnum):
    PERSONAL = "personal"
    BUSINESS = "business"
    CREATOR = "creator"


class PagePrivacy(StrEnum):
    """Who may read a page's content.

    `FOLLOWERS` is a group's private state under the name that says who can see it: the
    page's team and the people who follow it.
    """

    PUBLIC = "public"
    FOLLOWERS = "followers"


class ReportTarget(StrEnum):
    POST = "post"
    COMMENT = "comment"
    USER = "user"
    GROUP = "group"
    PAGE = "page"
    REEL = "reel"
    STORY = "story"
    MESSAGE = "message"


class ReportReason(StrEnum):
    SPAM = "spam"
    HARASSMENT = "harassment"
    HATE = "hate"
    NUDITY = "nudity"
    VIOLENCE = "violence"
    SCAM = "scam"
    IMPERSONATION = "impersonation"
    OTHER = "other"


class ReportStatus(StrEnum):
    OPEN = "open"
    REVIEWING = "reviewing"
    RESOLVED = "resolved"
    DISMISSED = "dismissed"


class ModerationActionKind(StrEnum):
    NONE = "none"
    WARN = "warn"
    REMOVE_CONTENT = "remove_content"
    SUSPEND_USER = "suspend_user"


class ContainerKind(StrEnum):
    USER = "user"
    GROUP = "group"
    PAGE = "page"


class ContainerRole(StrEnum):
    OWNER = "owner"
    ADMIN = "admin"
    MODERATOR = "moderator"
    MEMBER = "member"


class ContentType(StrEnum):
    POST = "post"
    STORY = "story"
    REEL = "reel"


class ReactionKind(StrEnum):
    LIKE = "like"
    LOVE = "love"
    HAHA = "haha"
    WOW = "wow"
    SAD = "sad"
    ANGRY = "angry"


class ThemeName(StrEnum):
    BSOCIAL_DARK = "bsocial-dark"
    BSOCIAL_LIGHT = "bsocial-light"
    MIDNIGHT = "midnight"
    EMBER = "ember"


class Language(StrEnum):
    EN = "en"
    AR = "ar"
