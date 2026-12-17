// サンプル用のインメモリ DB
type User = { id: number; name: string };
const users: User[] = [
  { id: 1, name: "Alice" },
  { id: 2, name: "Bob" },
];

export async function listUsers() {
  return users;
}

export async function getUser(id: number) {
  return users.find((u) => u.id === id);
}

export async function addUser(name: string) {
  users.push({ id: users.length + 1, name });
}
