import { describe, expect, it } from 'vitest';
import { Api, type Discovery } from './schema.ts';
import drive from './discovery/drive.json' with { type: 'json' };

const api = new Api(drive as Discovery);
const list = {
  kind: 'drive#fileList',
  files: [{ id: '1', name: 'a', capabilities: { canEdit: true, canTrash: false } }],
};

describe('partial responses', () => {
  it.each([
    ['*', list],
    ['files/id', { files: [{ id: '1' }] }],
    ['files(id,capabilities/canEdit)', { files: [{ id: '1', capabilities: { canEdit: true } }] }],
    ['kind, files(name)', { kind: 'drive#fileList', files: [{ name: 'a' }] }],
    ['nextPageToken', {}],
  ])('%s', (fields, expected) => {
    expect(api.select('FileList', list, fields)).toEqual(expected);
  });

  it('throws for a field that Google does not have', () => {
    expect(() => api.select('FileList', list, 'files(id,size2)')).toThrow('size2');
    expect(() => api.select('FileList', list, 'files(id')).toThrow('Invalid field selection');
  });
});

describe('the schema', () => {
  it('throws for unknown properties and wrong types', () => {
    expect(() => api.check('File', { name: 'x', colour: 1 })).toThrow('no property "colour"');
    expect(() => api.check('File', { size: 5 })).toThrow('File.size must be a string');
    expect(() => api.check('File', { capabilities: { canEdit: 'yes' } })).toThrow('boolean');
    expect(() => api.check('File', { appProperties: { gone: null } })).not.toThrow();
  });

  it('prefers a fixed path over one with a name in it', () => {
    expect(api.route('GET', 'files/generateIds').id).toBe('files.generateIds');
    expect(api.route('GET', 'files/a%20b').path).toEqual({ fileId: 'a b' });
  });
});
