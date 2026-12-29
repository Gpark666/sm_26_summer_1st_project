package com.opentoilet.controller;

import com.opentoilet.dto.response.ApiResponse;
import com.opentoilet.entity.Toilet;
import com.opentoilet.entity.enums.ApprovalStatus;
import com.opentoilet.repository.ToiletRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Optional;

@RestController
@RequestMapping("/api/v1/admin/toilets")
@RequiredArgsConstructor
public class AdminController {

    private final ToiletRepository toiletRepository;

    // 승인 대기 목록 조회 (관리자 전용)
    @GetMapping("/pending")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<List<Toilet>>> getPendingToilets() {
        List<Toilet> pendingToilets = toiletRepository.findByApprovalStatus(ApprovalStatus.PENDING);
        return ResponseEntity.ok(ApiResponse.ok(pendingToilets));
    }

    // 화장실 승인 (관리자 전용)
    @PatchMapping("/{id}/approve")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<Void>> approveToilet(@PathVariable Long id) {
        Optional<Toilet> optional = toiletRepository.findById(id);
        if (optional.isPresent()) {
            Toilet toilet = optional.get();
            toilet.updateApprovalStatus(ApprovalStatus.APPROVED);
            toiletRepository.save(toilet);
            return ResponseEntity.status(HttpStatus.OK)
                .body(ApiResponse.ok("화장실이 승인되었습니다.", null));
        }
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(ApiResponse.error("해당 화장실을 찾을 수 없습니다."));
    }

    // 화장실 반려 (관리자 전용)
    @PatchMapping("/{id}/reject")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<Void>> rejectToilet(@PathVariable Long id) {
        Optional<Toilet> optional = toiletRepository.findById(id);
        if (optional.isPresent()) {
            Toilet toilet = optional.get();
            toilet.updateApprovalStatus(ApprovalStatus.REJECTED);
            toiletRepository.save(toilet);
            return ResponseEntity.status(HttpStatus.OK)
                .body(ApiResponse.ok("화장실이 반려되었습니다.", null));
        }
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(ApiResponse.error("해당 화장실을 찾을 수 없습니다."));
    }
}
