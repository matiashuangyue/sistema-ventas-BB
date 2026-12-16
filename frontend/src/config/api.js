const RAW_API_URL =
  import.meta.env.VITE_API_URL || "https://sistema-ventas-bb.onrender.com";

export const API_URL = RAW_API_URL.replace(/\/+$/, "");

export async function apiFetch(url, options = {}) {
  const token = localStorage.getItem("token");
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(url, { ...options, headers, cache: "no-store" });

  if (token && localStorage.getItem("token") === token) {
    if (response.status === 401) window.dispatchEvent(new Event("sesion-vencida"));
    if (response.status === 403 && url !== `${API_URL}/auth/me`) {
      window.dispatchEvent(new Event("acceso-denegado"));
    }
  }

  return response;
}
