import { describe, expect, it } from 'vitest';
import { orderFolders } from './waTabs';

describe('v1.108: WhatsApp’s tabs in the order they were put', () => {
  it('as kept; what is missing — at the end, what is no more or twice — out', () => {
    expect(orderFolders(['work', 'customers', 'suppliers', 'personal'])).toEqual(['work', 'customers', 'suppliers', 'personal']);
    expect(orderFolders(['personal', 'gone', 'personal'])).toEqual(['personal', 'customers', 'suppliers', 'work']);
    expect(orderFolders(null)).toEqual(['customers', 'suppliers', 'personal', 'work']);
    expect(orderFolders('work')).toEqual(['customers', 'suppliers', 'personal', 'work']);
  });
});
