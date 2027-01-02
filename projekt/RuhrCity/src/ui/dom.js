// Gemeinsame UI-Helfer: Elementzugriff und Button-Gruppen.
export const $ = id => document.getElementById(id)

// Setzt die Klasse "active" für alle Elemente der Gruppe, deren data-Attribut passt.
export function markActive(selector, attr, expected) {
  const value = String(expected)
  document.querySelectorAll(selector).forEach(button => {
    button.classList.toggle('active', button.dataset[attr] === value)
  })
}
