-- A banner on the creator's page, and the chat profile a creator page follows.
ALTER TABLE creator_profiles ADD COLUMN banner TEXT;   -- like avatar: studio/<id> in storage
ALTER TABLE creator_profiles ADD COLUMN chat TEXT;     -- JSON: the chat profile it follows (id, login, server, and the pictures it last took)
