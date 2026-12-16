import { useEffect, useState } from "react";
import { API_URL, apiFetch } from "../config/api";

export const GRUPOS_AUTOR = [
  { valor: "", nombre: "Todas las ventas" },
  { valor: "admin", nombre: "Administradores" },
  { valor: "vendedor", nombre: "Todos los vendedores" },
  { valor: "sin-autor", nombre: "Sin autor registrado" },
];

export function nombreUsuario(usuario) {
  return `${usuario.nombre} (@${usuario.username})`;
}

export function nombreRol(rol) {
  return { admin: "Administrador", vendedor: "Vendedor" }[rol] || rol;
}

export function nombreFiltroAutor(autor, vendedores) {
  const grupo = GRUPOS_AUTOR.find(({ valor }) => valor === autor);
  if (grupo) return grupo.nombre;
  const vendedor = vendedores.find(({ id }) => String(id) === autor);
  return vendedor ? nombreUsuario(vendedor) : `Vendedor #${autor}`;
}

export function useAutoresVenta(habilitado = true) {
  const [vendedores, setVendedores] = useState([]);
  const [errorVendedores, setErrorVendedores] = useState(false);

  useEffect(() => {
    if (!habilitado) return;
    const controller = new AbortController();

    async function cargarVendedores() {
      try {
        const respuesta = await apiFetch(`${API_URL}/ventas/autores`, { signal: controller.signal });
        if (!respuesta.ok) throw new Error("Error al cargar los vendedores");
        const usuarios = await respuesta.json();
        if (!controller.signal.aborted) {
          setVendedores(usuarios);
          setErrorVendedores(false);
        }
      } catch {
        if (!controller.signal.aborted) setErrorVendedores(true);
      }
    }

    cargarVendedores();
    return () => controller.abort();
  }, [habilitado]);

  return { vendedores, errorVendedores };
}
