package com.opentoilet.controller;

import com.opentoilet.dto.response.ApiResponse;
import com.opentoilet.service.CoordinateBackfillService;
import com.opentoilet.service.CoordinateBackfillService.BackfillResult;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

// 관리자 전용: 좌표가 누락된 화장실 주소를 소량 배치로 지오코딩 보강
@RestController
@RequestMapping("/api/v1/admin")
@RequiredArgsConstructor
public class ToiletCoordinateController {

    private final CoordinateBackfillService coordinateBackfillService;

    @PostMapping("/geocode-missing")
    public ResponseEntity<ApiResponse<BackfillResult>> backfillMissingCoordinates(
            @RequestParam(value = "batchSize", defaultValue = "50") int batchSize,
            @RequestParam(value = "afterId", defaultValue = "0") long afterId,
            @RequestParam(value = "delayMs", defaultValue = "100") long delayMs
    ) {
        try {
            BackfillResult result = coordinateBackfillService.backfillMissingCoordinates(batchSize, afterId, delayMs);
            String message = String.format(
                    "좌표 보강 배치 완료: 시도 %d건, 성공 %d건, 실패 %d건, 수동 확인 %d건, 남은 누락 %d건",
                    result.attempted(), result.updated(), result.failed(), result.manualReviewCount(), result.remainingMissingCount());
            return ResponseEntity.ok(ApiResponse.ok(message, result));
        } catch (IllegalStateException e) {
            return ResponseEntity.badRequest().body(ApiResponse.error(e.getMessage()));
        }
    }
}
