import { GRUPOS_AUTOR, nombreUsuario } from "../services/autoresVenta";

export function FiltroAutor({ id, value, onChange, vendedores, errorVendedores }) {
  return (
    <div style={{ minWidth: 0 }}>
      <label style={styles.label} htmlFor={id}>Registrada por</label>
      <select id={id} name="autor" style={styles.input} value={value} onChange={onChange}>
        {GRUPOS_AUTOR.map(({ valor, nombre }) => (
          <option key={valor} value={valor}>{nombre}</option>
        ))}
        {vendedores.length > 0 && (
          <optgroup label="Por vendedor">
            {vendedores.map((usuario) => (
              <option key={usuario.id} value={usuario.id}>{nombreUsuario(usuario)}</option>
            ))}
          </optgroup>
        )}
      </select>
      {errorVendedores && (
        <div role="alert" style={styles.error}>No se pudo cargar la lista de vendedores.</div>
      )}
    </div>
  );
}

const styles = {
  label: { display: "block", fontSize: 14, marginBottom: 6, color: "var(--text-soft)" },
  input: {
    width: "100%",
    padding: 10,
    borderRadius: 10,
    border: "1px solid var(--border-strong)",
    fontSize: 15,
  },
  error: { color: "var(--danger)", fontSize: 13, marginTop: 6 },
};
