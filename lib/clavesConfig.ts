/**
 * Claves de la tabla `configuracion` que también lee el servidor (la Edge
 * Function de alertas). Viven acá, sin importar Dexie, para poder usarlas en
 * ese bundle. `lib/db.ts` las vuelve a exportar.
 */
export const CLAVE_TARIFA_MEDIO_TURNO = "tarifa_medio_turno";
export const CLAVE_TARIFA_TURNO_COMPLETO = "tarifa_turno_completo";
export const CLAVE_SUELDO_DOMINGOS = "sueldo_diario_domingos";
/** Desde qué día ("yyyy-MM-dd") se arrastra la diferencia entre lo que corresponde cobrar y lo cobrado. Vacío = apagado. */
export const CLAVE_SUELDO_ARRASTRE_DESDE = "sueldo_diario_arrastre_desde";
export const CLAVE_SUELDO_DIAS_LIBRES = "sueldo_diario_dias_libres";
/** JSON con los feriados ("yyyy-MM-dd") en los que sí se trabaja. */
export const CLAVE_SUELDO_FERIADOS_TRABAJADOS = "sueldo_diario_feriados_trabajados";
/** "0" apaga el aviso push de saldo en riesgo (por defecto prendido). */
export const CLAVE_PUSH_ALERTA_SALDO = "push_alerta_saldo";
/** "0" apaga el aviso push del cierre del día (por defecto prendido). */
export const CLAVE_PUSH_CIERRE_DIA = "push_cierre_dia";
/** Ajuste (número, + a favor) que fija el saldo del sueldo a un valor dado: se suma a lo calculado por días y cobros. */
export const CLAVE_SUELDO_AJUSTE = "sueldo_diario_ajuste";
