// サンプル用のインメモリ DB（状態は JS ワーカーごとに別になる点に注意）
type User = { id: number; name: string; createdAt: Date; tags: Set<string> };
let nextId = 3;
const users: User[] = [
  { id: 1, name: "Alice", createdAt: new Date("2026-01-01T09:00:00Z"), tags: new Set(["admin"]) },
  { id: 2, name: "Bob", createdAt: new Date("2026-02-01T09:00:00Z"), tags: new Set() },
];

export async function listUsers(q = "") {
  return users.filter((u) => u.name.toLowerCase().includes(q.toLowerCase()));
}

export async function getUser(id: number) {
  return users.find((u) => u.id === id);
}

export async function addUser(name: string) {
  const user = { id: nextId++, name, createdAt: new Date(), tags: new Set<string>() };
  users.push(user);
  return user;
}

export async function deleteUser(id: number) {
  const i = users.findIndex((u) => u.id === id);
  if (i >= 0) users.splice(i, 1);
}
