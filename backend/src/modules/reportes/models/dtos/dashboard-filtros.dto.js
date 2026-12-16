class DashboardFiltrosDto {
  constructor(query = {}) {
    this.desde = query.desde;
    this.hasta = query.hasta;
    this.autor = query.autor;
  }

  static from(query) {
    return new DashboardFiltrosDto(query);
  }
}

module.exports = DashboardFiltrosDto;
