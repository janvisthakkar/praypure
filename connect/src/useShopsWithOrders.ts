import { useEffect, useState } from 'react';
import { retailerIdsWithOrders } from './api';

export function useShopsWithOrders(ids: string[]) {
  const key = [...new Set(ids.filter(Boolean))].sort().join(',');
  const [withOrders, setWithOrders] = useState<Set<string>>(new Set());
  useEffect(() => {
    const list = key ? key.split(',') : [];
    if (!list.length) {
      setWithOrders(new Set());
      return;
    }
    let live = true;
    retailerIdsWithOrders(list).then(found => {
      if (live) setWithOrders(new Set(found));
    }, () => {
      if (live) setWithOrders(new Set());
    });
    return () => { live = false; };
  }, [key]);
  return { has: (id: string) => withOrders.has(id) };
}
