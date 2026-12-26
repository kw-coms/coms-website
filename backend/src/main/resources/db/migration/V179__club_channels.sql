-- Members-only chat and account links (JSON, like contact_links_json). Never part of the public site-settings response.
ALTER TABLE site_settings ADD COLUMN club_channels_json TEXT;
