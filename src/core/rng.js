// Deterministischer Zufallsgenerator (LCG) – zentral fuer Weltaufbau und Gameplay.
export function createRng(initialSeed) {
  let seed = initialSeed
  return {
    next() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    },
    pick(list) {
      return list[Math.floor(this.next() * list.length)]
    },
    get seed() {
      return seed
    },
    set seed(value) {
      seed = value
    },
  }
}

export const rng = createRng(14763)
export const rnd = () => rng.next()
export const pick = list => list[Math.floor(rnd() * list.length)]
