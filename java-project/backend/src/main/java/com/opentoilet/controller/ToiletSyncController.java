package com.opentoilet.controller;

import com.opentoilet.dto.response.ApiResponse;
import com.opentoilet.service.PublicRestroomSyncService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

// 관리자 전용: 공공데이터 화장실 정보를 수동으로 동기화한다.
// 기존 /api/v1/admin/** 보안 정책(hasRole("ADMIN"))을 자동으로 적용받는다.
@RestController
@RequestMapping("/api/v1/admin")
@RequiredArgsConstructor
public class ToiletSyncController {

    private final PublicRestroomSyncService syncService;

    @PostMapping("/sync-public-restroom")
    public ResponseEntity<ApiResponse<PublicRestroomSyncService.SyncSummary>> synchronizePublicRestroom() {
        PublicRestroomSyncService.SyncSummary result = syncService.synchronize();
        return ResponseEntity.ok(ApiResponse.ok("공공데이터 동기화가 완료되었습니다.", result));
    }
}
