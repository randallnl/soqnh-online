ALTER TABLE events ADD COLUMN homepage_boosted INTEGER NOT NULL DEFAULT 0 CHECK (homepage_boosted IN (0, 1));
