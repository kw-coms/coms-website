-- The single row that CtfLabService locks for every lab start (see V170).
INSERT INTO ctf_lab_start_lock (id) SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM ctf_lab_start_lock);
