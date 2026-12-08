package com.coms.backend.repository;

import com.coms.backend.domain.WebPushVapidKey;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WebPushVapidKeyRepository extends JpaRepository<WebPushVapidKey, Long> {
}
