package com.opentoilet.config;

import lombok.RequiredArgsConstructor;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Local-only guard for operations that persist synchronized or geocoded data. */
@Component
@RequiredArgsConstructor
public class LocalDatabaseWriteGuard {
    private static final Pattern ALLOWED_URL = Pattern.compile(
            "^jdbc:mysql://(?:localhost|127\\.0\\.0\\.1):3306/(open_toilet_devtest)(?:\\?.*)?$",
            Pattern.CASE_INSENSITIVE);

    private final Environment environment;
    private final DataSource dataSource;

    public String requireSafeLocalDatabase() {
        if (!environment.acceptsProfiles(Profiles.of("local"))) {
            throw new IllegalStateException("Data updates are allowed only with the local Spring profile.");
        }
        String jdbcUrl = environment.getProperty("spring.datasource.url", "");
        Matcher matcher = ALLOWED_URL.matcher(jdbcUrl.trim());
        if (!matcher.matches()) {
            throw new IllegalStateException("Data updates require a local MySQL URL for open_toilet_devtest.");
        }
        String expectedDatabase = matcher.group(1).toLowerCase();
        try (Connection connection = dataSource.getConnection()) {
            String catalog = connection.getCatalog();
            if (catalog == null || !expectedDatabase.equalsIgnoreCase(catalog)) {
                throw new IllegalStateException("Connected database does not match the allowed local database URL.");
            }
            return expectedDatabase;
        } catch (SQLException exception) {
            throw new IllegalStateException("Could not verify the local database before updating data.");
        }
    }
}
