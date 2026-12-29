package com.opentoilet.dto.response;

import java.time.Instant;

public record AuthSessionResponse(String accessToken, String refreshToken, String tokenType,
                                  Instant expiresAt, Instant refreshExpiresAt, UserResponse user) {
    public record UserResponse(Long id, String username) { }
}
