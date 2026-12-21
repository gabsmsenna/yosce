package br.com.easyosce.ops;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class AccountProvisionerTest {
    @Test
    void normalizesEmailAndValidatesRolesAndPassword() {
        var request = AccountProvisioner.Request.parse(
            1L,
            "Logia Medicina",
            " Socio@UseLogia.com.br ",
            "senha-forte-1234",
            "Dr. Gabriel",
            true,
            true,
            true
        );

        assertEquals("socio@uselogia.com.br", request.email());
        assertEquals("Logia Medicina", request.institutionName());
        assertEquals("Dr. Gabriel", request.examinerName());
        assertTrue(request.coordinator());
        assertTrue(request.evaluator());
        assertTrue(request.active());
    }

    @Test
    void rejectsWeakPasswordsAndInvalidRoleCombinations() {
        assertThrows(IllegalArgumentException.class, () -> AccountProvisioner.Request.parse(
            1L, "Logia", "socio@uselogia.com.br", "curta", "Dr. Gabriel", true, false, true
        ));
        assertThrows(IllegalArgumentException.class, () -> AccountProvisioner.Request.parse(
            1L, "Logia", "invalido", "senha-forte-1234", "Dr. Gabriel", true, false, true
        ));
        assertThrows(IllegalArgumentException.class, () -> AccountProvisioner.Request.parse(
            1L, "Logia", "socio@uselogia.com.br", "senha-forte-1234", null, false, false, true
        ));
        assertThrows(IllegalArgumentException.class, () -> AccountProvisioner.Request.parse(
            1L, "Logia", "socio@uselogia.com.br", "senha-forte-1234", " ", false, true, true
        ));
    }

    @Test
    void allowsDeactivatingAccountWithoutPasswordOrRoles() {
        var request = AccountProvisioner.Request.parse(
            1L, null, "socio@uselogia.com.br", null, null, false, false, false
        );

        assertFalse(request.active());
        assertFalse(request.coordinator());
        assertFalse(request.evaluator());
    }
}
