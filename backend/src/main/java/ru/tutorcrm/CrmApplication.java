package ru.tutorcrm;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.beans.factory.annotation.Value;
import java.time.Clock;
import java.time.ZoneId;

@SpringBootApplication
public class CrmApplication {
    public static void main(String[] args) { SpringApplication.run(CrmApplication.class, args); }
    @Bean Clock clock(@Value("${crm.zone}") String zone) { return Clock.system(ZoneId.of(zone)); }
}
