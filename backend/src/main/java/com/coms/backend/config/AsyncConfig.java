package com.coms.backend.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.task.TaskExecutor;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

/**
 * Enables @Async and provides a small bounded executor for push dispatch.
 * Push fan-out used to run synchronously inside the request thread, so
 * creating a notice blocked on one FCM round-trip per member.
 */
@Configuration
@EnableAsync
public class AsyncConfig {

    @Bean(name = "opportunityExecutor")
    public TaskExecutor opportunityExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setThreadNamePrefix("opportunity-");
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setQueueCapacity(0);
        return executor;
    }

    @Bean(name = "pushExecutor")
    public TaskExecutor pushExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setThreadNamePrefix("push-");
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(4);
        executor.setQueueCapacity(1000);
        executor.initialize();
        return executor;
    }

    /**
     * Standard web push, kept apart from {@code pushExecutor}: a slow push service holds a worker
     * for up to the delivery deadline, and that must never delay native (FCM) delivery or fill its
     * queue. A full queue rejects, and the dispatcher logs the dropped notification.
     */
    @Bean(name = "webPushExecutor")
    public TaskExecutor webPushExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setThreadNamePrefix("web-push-");
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(4);
        executor.setQueueCapacity(2000);
        executor.initialize();
        return executor;
    }

    /**
     * Outgoing mail that a request should not wait for (recruit application mails). SMTP can take
     * seconds; sending inline held the request thread — and its database connection — meanwhile.
     */
    @Bean(name = "mailExecutor")
    public TaskExecutor mailExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setThreadNamePrefix("mail-");
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(2000);
        executor.initialize();
        return executor;
    }
}
