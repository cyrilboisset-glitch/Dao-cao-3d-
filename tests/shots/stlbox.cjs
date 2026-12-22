/** A closed box as ASCII STL text (12 triangles), for the browser tests and screenshots. */
module.exports = function boxStl(w, d, h) {
  const p = [[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0], [0, 0, h], [w, 0, h], [w, d, h], [0, d, h]];
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const tri = (a, b, c) => `facet normal 0 0 0\nouter loop\n${[a, b, c].map((i) => `vertex ${p[i].join(" ")}`).join("\n")}\nendloop\nendfacet\n`;
  return `solid box\n${quads.map(([a, b, c, e]) => tri(a, b, c) + tri(a, c, e)).join("")}endsolid box\n`;
};
