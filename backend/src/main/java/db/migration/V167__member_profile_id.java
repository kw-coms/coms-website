package db.migration;

import com.coms.backend.domain.ProfileIds;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.HashSet;
import java.util.Set;

/**
 * Gives every member a public profile id. A Java migration because the ids are random: PostgreSQL could only make them
 * with an extension (pgcrypto) or a predictable expression, and the backfill must be random and collision-free.
 * Adds the column empty, fills each row, then makes it NOT NULL and unique.
 */
public class V167__member_profile_id extends BaseJavaMigration {
    @Override
    public void migrate(Context context) throws Exception {
        Connection db = context.getConnection();
        try (Statement sql = db.createStatement()) {
            sql.execute("ALTER TABLE members ADD COLUMN profile_id VARCHAR(10)");
        }
        Set<String> used = new HashSet<>();
        try (Statement select = db.createStatement();
             ResultSet rows = select.executeQuery("SELECT id FROM members");
             PreparedStatement update = db.prepareStatement("UPDATE members SET profile_id = ? WHERE id = ?")) {
            while (rows.next()) {
                String profileId = ProfileIds.next(used::contains);
                used.add(profileId);
                update.setString(1, profileId);
                update.setLong(2, rows.getLong(1));
                update.addBatch();
            }
            update.executeBatch();
        }
        try (Statement sql = db.createStatement()) {
            sql.execute("ALTER TABLE members ALTER COLUMN profile_id SET NOT NULL");
            sql.execute("CREATE UNIQUE INDEX uq_members_profile_id ON members (profile_id)");
        }
    }
}
