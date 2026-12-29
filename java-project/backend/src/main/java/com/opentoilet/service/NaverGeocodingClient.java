package com.opentoilet.service;

import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.client.ResourceAccessException;

import java.util.Locale;
import java.util.Optional;
import java.net.http.HttpClient;
import java.time.Duration;

// 네이버 클라우드 플랫폼 Geocoding API 클라이언트 (백엔드 환경변수 전용)
@Component
@RequiredArgsConstructor
@Slf4j
public class NaverGeocodingClient implements AddressGeocoder {

    private final RestClient.Builder restClientBuilder;

    @Value("${NAVER_GEOCODING_CLIENT_ID:}")
    private String clientId;

    @Value("${NAVER_GEOCODING_CLIENT_SECRET:}")
    private String clientSecret;

    @Value("${NAVER_GEOCODING_API_URL:${naver.geocoding.api-url:https://maps.apigw.ntruss.com/map-geocode/v2/geocode}}")
    private String apiUrl;
    private RestClient client;

    private static final int MAX_ATTEMPTS = 3;
    private static final long MAX_RETRY_DELAY_MS = 5_000L;

    @PostConstruct
    void initializeClient() {
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(10));
        this.client = restClientBuilder.requestFactory(requestFactory).build();
    }

    public boolean isConfigured() {
        return clientId != null && !clientId.isBlank()
                && clientSecret != null && !clientSecret.isBlank();
    }

    @Override
    public Optional<Coordinates> geocode(String address) {
        return Optional.ofNullable(geocodeDetailed(address).coordinates());
    }

    @Override
    public GeocodeResult geocodeDetailed(String address) {
        if (!isConfigured()) {
            throw new GeocodingException(FailureReason.AUTHENTICATION,
                    "NAVER_GEOCODING_CLIENT_ID 또는 NAVER_GEOCODING_CLIENT_SECRET 환경변수가 설정되지 않았습니다.");
        }
        if (address == null || address.isBlank()) {
            return GeocodeResult.failed(FailureReason.NO_ADDRESS);
        }

        JsonNode root = requestWithRetry(address.trim());
        if (root == null || !"OK".equalsIgnoreCase(root.path("status").asText())) {
            return GeocodeResult.failed(FailureReason.API_ERROR);
        }
        JsonNode addresses = root.path("addresses");
        if (!addresses.isArray() || addresses.isEmpty()) {
            return GeocodeResult.failed(FailureReason.NO_RESULT);
        }

        int matchingCandidates = 0;
        Coordinates uniqueCoordinates = null;
        for (JsonNode candidate : addresses) {
            String road = candidate.path("roadAddress").asText("");
            String lot = candidate.path("jibunAddress").asText("");
            String matchedAddress = matchingAddress(address, road, lot);
            if (matchedAddress == null) continue;
            matchingCandidates++;
            // 동일 좌표라도 후보 주소가 복수면 API 결과가 유일하다고 볼 수 없어 보류한다.
            if (matchingCandidates > 1) {
                return GeocodeResult.failed(FailureReason.AMBIGUOUS_RESULT);
            }
            String xText = candidate.path("x").asText("").trim();
            String yText = candidate.path("y").asText("").trim();
            if (xText.isEmpty() || yText.isEmpty()) continue;
            try {
                double longitude = Double.parseDouble(xText);
                double latitude = Double.parseDouble(yText);
                if (isValidKoreaCoordinate(latitude, longitude)) {
                    if (uniqueCoordinates == null) {
                        uniqueCoordinates = new Coordinates(latitude, longitude, matchedAddress, road, lot);
                    } else if (Double.compare(uniqueCoordinates.latitude(), latitude) != 0
                            || Double.compare(uniqueCoordinates.longitude(), longitude) != 0) {
                        return GeocodeResult.failed(FailureReason.AMBIGUOUS_RESULT);
                    }
                }
            } catch (NumberFormatException ignored) {
                // Another candidate may contain valid coordinates; never persist malformed values.
            }
        }
        if (uniqueCoordinates != null) {
            return GeocodeResult.matched(uniqueCoordinates);
        }
        return GeocodeResult.failed(matchingCandidates > 0
                ? FailureReason.INVALID_COORDINATE : FailureReason.ADDRESS_MISMATCH);
    }

    private JsonNode requestWithRetry(String address) {
        for (int attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            try {
                return client
                        .get()
                        .uri(apiUrl + "?query={query}", address)
                        .header("X-NCP-APIGW-API-KEY-ID", clientId.trim())
                        .header("X-NCP-APIGW-API-KEY", clientSecret.trim())
                        .header("Accept", "application/json")
                        .retrieve()
                        .body(JsonNode.class);
            } catch (RestClientResponseException e) {
                int status = e.getStatusCode().value();
                if (status == 401 || status == 403) {
                    throw new GeocodingException(FailureReason.AUTHENTICATION,
                            "Naver Geocoding 인증 실패 (HTTP " + status + "). 배치를 중단합니다.");
                }
                if (status == 429 && attempt < MAX_ATTEMPTS) {
                    pause(retryDelay(e.getResponseHeaders() == null ? null : e.getResponseHeaders().getFirst("Retry-After"), attempt));
                    continue;
                }
                if (status >= 500 && attempt < MAX_ATTEMPTS) {
                    pause(backoff(attempt));
                    continue;
                }
                if (status == 429) {
                    throw new GeocodingException(FailureReason.RATE_LIMIT,
                            "Naver Geocoding 요청 제한이 반복되어 배치를 중단합니다.");
                }
                throw new GeocodingException(FailureReason.API_ERROR,
                        "Naver Geocoding 요청 실패 (HTTP " + status + ").");
            } catch (ResourceAccessException e) {
                if (attempt < MAX_ATTEMPTS) {
                    pause(backoff(attempt));
                    continue;
                }
                throw new GeocodingException(FailureReason.NETWORK,
                        "Naver Geocoding 네트워크 오류가 반복되어 배치를 중단합니다.");
            } catch (RestClientException e) {
                throw new GeocodingException(FailureReason.API_ERROR,
                        "Naver Geocoding 응답을 처리하지 못했습니다.");
            }
        }
        throw new GeocodingException(FailureReason.NETWORK, "Naver Geocoding 요청을 완료하지 못했습니다.");
    }

    private long retryDelay(String retryAfter, int attempt) {
        if (retryAfter != null) {
            try {
                return Math.min(MAX_RETRY_DELAY_MS, Math.max(0L, Long.parseLong(retryAfter.trim()) * 1000L));
            } catch (NumberFormatException ignored) {
                try {
                    long millis = java.time.Duration.between(java.time.Instant.now(),
                            java.time.ZonedDateTime.parse(retryAfter, java.time.format.DateTimeFormatter.RFC_1123_DATE_TIME).toInstant()).toMillis();
                    return Math.min(MAX_RETRY_DELAY_MS, Math.max(0L, millis));
                } catch (RuntimeException ignoredDate) {
                    return backoff(attempt);
                }
            }
        }
        return backoff(attempt);
    }

    private long backoff(int attempt) {
        return Math.min(MAX_RETRY_DELAY_MS, 500L << Math.max(0, attempt - 1));
    }

    private void pause(long delayMs) {
        try {
            Thread.sleep(delayMs);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new GeocodingException(FailureReason.NETWORK, "Naver Geocoding 재시도가 중단되었습니다.");
        }
    }

    private boolean isValidKoreaCoordinate(double latitude, double longitude) {
        return Double.isFinite(latitude) && Double.isFinite(longitude)
                && latitude >= 33.0 && latitude <= 39.7
                && longitude >= 124.0 && longitude <= 132.0;
    }

    private String matchingAddress(String requested, String roadAddress, String lotAddress) {
        String normalizedRequested = normalizeAddress(requested);
        for (String candidate : new String[]{roadAddress, lotAddress}) {
            String normalizedCandidate = normalizeAddress(candidate);
            if (!normalizedCandidate.isEmpty() && addressesMatch(normalizedRequested, normalizedCandidate)) return candidate;
        }
        return null;
    }

    private boolean addressesMatch(String requested, String candidate) {
        if (requested.equals(candidate)) return true;
        // 주소에 건물/지번 번호가 포함된 경우만, 응답 뒤에 건물명이 붙은 형태를 허용한다.
        // 숫자나 하이픈 일부만 일치하는 다른 건물은 저장하지 않는다.
        if (!requested.matches(".*\\d+(?:-\\d+)?$") || !candidate.startsWith(requested)) return false;
        String suffix = candidate.substring(requested.length());
        return !suffix.isEmpty() && !Character.isDigit(suffix.charAt(0)) && suffix.charAt(0) != '-';
    }

    private String normalizeAddress(String address) {
        return address == null ? "" : address.toLowerCase(Locale.ROOT).replaceAll("[\\s,·]", "").trim();
    }
}
