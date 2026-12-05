CREATE TABLE sent_notifications_log (
    username TEXT NOT NULL,
    kind TEXT NOT NULL,
    dedupe_key TEXT NOT NULL,
    sent_at TIMESTAMP NOT NULL DEFAULT timezone('UTC', CURRENT_TIMESTAMP),
    PRIMARY KEY (kind, dedupe_key)
);

CREATE TABLE user_notification_preferences (
    username TEXT NOT NULL,
    kind TEXT NOT NULL,
    enabled BOOLEAN NOT NULL,
    PRIMARY KEY (username, kind)
);
