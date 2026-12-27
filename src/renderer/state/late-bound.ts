// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An object known only later (an environment a module is given at install): stands for the one `read` gives,
// looked up at each access. A Proxy forwards every read, which the compiler cannot express: the overload says it.

function lateBound<T extends object>(read: () => T): T;
function lateBound(read: () => object): object {
  return new Proxy(
    {},
    {
      get: (_target, name) => {
        const held: unknown = Reflect.get(read(), name);
        return held;
      },
    },
  );
}

export { lateBound };
