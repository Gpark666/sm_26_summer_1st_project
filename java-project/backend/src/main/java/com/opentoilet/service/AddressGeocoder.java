package com.opentoilet.service;

import java.util.Optional;

// 주소를 WGS84 위도·경도 좌표로 변환하는 지오코더 인터페이스
public interface AddressGeocoder {

    Optional<Coordinates> geocode(String address);

    default GeocodeResult geocodeDetailed(String address) {
        return geocode(address)
                .map(GeocodeResult::matched)
                .orElseGet(() -> GeocodeResult.failed(FailureReason.NO_RESULT));
    }

    enum FailureReason {
        NO_ADDRESS,
        NO_RESULT,
        ADDRESS_MISMATCH,
        AMBIGUOUS_RESULT,
        ADDRESS_PAIR_REQUIRES_REVIEW,
        INVALID_COORDINATE,
        PARTIAL_COORDINATE_REQUIRES_REVIEW,
        AUTHENTICATION,
        RATE_LIMIT,
        NETWORK,
        API_ERROR
    }

    record GeocodeResult(Coordinates coordinates, FailureReason failureReason) {
        public static GeocodeResult matched(Coordinates coordinates) {
            return new GeocodeResult(coordinates, null);
        }

        public static GeocodeResult failed(FailureReason reason) {
            return new GeocodeResult(null, reason);
        }

        public boolean isMatched() {
            return coordinates != null;
        }
    }

    class GeocodingException extends RuntimeException {
        private final FailureReason reason;

        public GeocodingException(FailureReason reason, String message) {
            super(message);
            this.reason = reason;
        }

        public FailureReason reason() {
            return reason;
        }
    }

    record Coordinates(
            double latitude,
            double longitude,
            String matchedAddress,
            String matchedRoadAddress,
            String matchedLotAddress
    ) {
        public Coordinates(double latitude, double longitude) {
            this(latitude, longitude, null, null, null);
        }

        public Coordinates(double latitude, double longitude, String matchedAddress) {
            this(latitude, longitude, matchedAddress, null, null);
        }
    }
}
