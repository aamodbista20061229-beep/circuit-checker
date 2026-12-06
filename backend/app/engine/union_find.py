"""Generic Disjoint Set Union (Union-Find) data structure."""

from typing import Generic, Hashable, TypeVar

T = TypeVar("T", bound=Hashable)


class DisjointSetUnion(Generic[T]):
    """Union-Find with path compression and union by rank."""

    def __init__(self) -> None:
        self._parent: dict[T, T] = {}
        self._rank: dict[T, int] = {}

    def add(self, item: T) -> None:
        """Register an element as its own singleton set if not already present."""
        if item not in self._parent:
            self._parent[item] = item
            self._rank[item] = 0

    def find(self, item: T) -> T:
        """Find the canonical root representative of `item` with path compression."""
        root = item
        while self._parent[root] != root:
            root = self._parent[root]
        curr = item
        while curr != root:
            nxt = self._parent[curr]
            self._parent[curr] = root
            curr = nxt
        return root

    def union(self, a: T, b: T) -> T:
        """Merge the sets containing `a` and `b` and return the resulting root."""
        root_a = self.find(a)
        root_b = self.find(b)
        if root_a == root_b:
            return root_a
        rank_a = self._rank[root_a]
        rank_b = self._rank[root_b]
        if rank_a < rank_b:
            root_a, root_b = root_b, root_a
        self._parent[root_b] = root_a
        if rank_a == rank_b:
            self._rank[root_a] += 1
        return root_a
