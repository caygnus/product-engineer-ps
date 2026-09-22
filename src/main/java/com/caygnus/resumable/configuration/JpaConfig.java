package com.caygnus.resumable.configuration;

import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;

/**
 * Explicit JPA scanning for the resumable conversation packages.
 */
@Configuration
@EnableJpaRepositories(basePackages = "com.caygnus.resumable.repository")
@EntityScan(basePackages = "com.caygnus.resumable.model")
public class JpaConfig {
}
