package ru.tutorcrm;

import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

@Component @Order(0)
public class PlanMigration implements CommandLineRunner {
    private final CrmService crm;
    public PlanMigration(CrmService crm) { this.crm=crm; }
    @Override public void run(String... args) { crm.migrateLegacyPlan(); }
}
