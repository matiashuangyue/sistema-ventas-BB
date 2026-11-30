import { useEffect, useRef } from "react";
import styles from "./BorrarBorradorDialog.module.css";

export default function BorrarBorradorDialog({ onCancelar, onConfirmar, deshabilitado }) {
  const dialogoRef = useRef(null);

  useEffect(() => {
    const dialogo = dialogoRef.current;
    dialogo.showModal();
    return () => dialogo.close();
  }, []);

  function cancelar() {
    dialogoRef.current.close();
    onCancelar();
  }

  function confirmar() {
    if (deshabilitado) return;
    dialogoRef.current.close();
    onConfirmar();
  }

  return (
    <dialog
      ref={dialogoRef}
      className={styles.dialogo}
      role="alertdialog"
      aria-labelledby="borrar-borrador-titulo"
      aria-describedby="borrar-borrador-descripcion borrar-borrador-advertencia"
      onCancel={(event) => {
        event.preventDefault();
        cancelar();
      }}
    >
      <h3 id="borrar-borrador-titulo">¿Borrar el pedido en curso?</h3>
      <p id="borrar-borrador-descripcion">
        Se eliminarán todos los productos y datos cargados en este pedido.
      </p>
      <p id="borrar-borrador-advertencia" className={styles.advertencia}>
        Esta acción no se puede deshacer.
      </p>
      <div className={styles.acciones}>
        <button type="button" className={styles.cancelar} onClick={cancelar} autoFocus>
          Cancelar
        </button>
        <button
          type="button"
          className={styles.borrar}
          onClick={confirmar}
          disabled={deshabilitado}
        >
          Borrar pedido
        </button>
      </div>
    </dialog>
  );
}
