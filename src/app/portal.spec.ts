import { TestBed } from '@angular/core/testing';
import { provideRouter, ActivatedRoute } from '@angular/router';
import { Api, Auth, Catalog, Queue, Entry } from './api';
import { Portal } from './portal';

describe('Обновлённый API очередей', () => {
  let portal: Portal;
  let api: { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };
  const catalog: Catalog = {
    groups: [{ id: 1, name: 'Группа' }],
    subjects: [{ id: 2, name: 'Предмет' }],
    teachers: [{ id: 8, firstName: 'Иван', lastName: 'Иванов', groupIds: [1] }],
    tasks: [{ id: 4, subjectId: 2, name: 'Лабораторная', maxPoints: 10 }],
  };
  const queue: Queue = {
    id: 3,
    title: 'Очередь',
    subject: 'Предмет',
    teacher: 'Иванов Иван',
    room: '101',
    opensAt: '2020-01-01T00:00:00Z',
    groupIds: [1],
    isClosed: false,
  };
  const entry: Entry = {
    id: 12,
    taskId: 4,
    queueId: 3,
    studentId: 7,
    joinedAt: '2026-01-01T00:00:00Z',
  };
  beforeEach(() => {
    sessionStorage.setItem('queue-token', 'x.' + btoa(JSON.stringify({ sub: 7 })) + '.x');
    api = { get: vi.fn().mockResolvedValue([]), post: vi.fn().mockResolvedValue(entry) };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Api, useValue: api },
        { provide: ActivatedRoute, useValue: { snapshot: { routeConfig: { path: 'queues' } } } },
      ],
    });
    portal = TestBed.runInInjectionContext(() => new Portal());
    TestBed.inject(Auth).account.set({ passNumber: '000001', role: 'Student' });
    portal.catalog.set(catalog);
    portal.queues.set([queue]);
    portal.students.set([{ id: 7, firstName: 'Пётр', lastName: 'Петров', group: 'Группа' }]);
  });
  afterEach(() => {
    portal.ngOnDestroy();
    sessionStorage.clear();
  });
  it('отправляет taskId и queueId, без выбора чужого студента', async () => {
    portal.selectedQueue.set(queue);
    portal.entryForm.setValue({ queueId: 3, taskId: 4 });
    await portal.join();
    expect(api.post).toHaveBeenCalledWith('entries', { queueId: 3, taskId: 4 });
  });
  it('не записывает в закрытую очередь или очередь другой группы', async () => {
    portal.selectedQueue.set({ ...queue, isClosed: true });
    portal.entryForm.setValue({ queueId: 3, taskId: 4 });
    await portal.join();
    expect(api.post).not.toHaveBeenCalled();
    expect(portal.canJoin({ ...queue, groupIds: [9] })).toBe(false);
  });
  it('показывает отмену только для своей активной записи', () => {
    portal.activeEntries.set(new Set([12]));
    expect(portal.canCancel(entry)).toBe(true);
    expect(portal.canCancel({ ...entry, studentId: 9 })).toBe(false);
    portal.activeEntries.set(new Set());
    expect(portal.canCancel(entry)).toBe(false);
  });
  it('администратор записывает выбранного студента и может отменить его активную запись', async () => {
    TestBed.inject(Auth).account.set({ id: 99, passNumber: '000099', role: 'Admin' });
    portal.selectedQueue.set(queue);
    portal.entryForm.setValue({ queueId: 3, taskId: 4 });
    await portal.join();
    expect(api.post).not.toHaveBeenCalled();
    portal.adminStudent = 7;
    await portal.join();
    expect(api.post).toHaveBeenCalledWith('entries/students/7', { queueId: 3, taskId: 4 });
    portal.activeEntries.set(new Set([12]));
    expect(portal.canCancel(entry)).toBe(true);
  });
  it('разрешает закрытие только после наступления времени открытия', () => {
    TestBed.inject(Auth).account.set({ passNumber: '000099', role: 'Admin' });
    portal.now.set(Date.parse(queue.opensAt) - 1);
    expect(portal.canClose(queue)).toBe(false);
    expect(portal.waitingCount).toBe(1);
    portal.now.update((t) => t + 1);
    expect(portal.canClose(queue)).toBe(true);
    expect(portal.openCount).toBe(1);
    expect(portal.canClose({ ...queue, isClosed: true })).toBe(false);
  });
  it('фильтрует личные результаты студента и считает успешные сдачи', () => {
    portal.entries.set([entry, { ...entry, id: 13, studentId: 8 }]);
    const result = {
      entryId: 12,
      result: 1,
      points: 10,
      description: null,
      startedAt: null,
      finishedAt: null,
    };
    portal.results.set([result, { ...result, entryId: 13 }]);
    portal.search = 'лабораторная';
    expect(portal.filteredResults).toEqual([result]);
    portal.filter = '0';
    expect(portal.filteredResults).toEqual([]);
    expect(portal.passedCount).toBe(1);
  });
  it('разрешает преподавателю только свою очередь, старосте — свою группу', () => {
    sessionStorage.setItem('queue-token', 'x.' + btoa(JSON.stringify({ sub: 8 })) + '.x');
    TestBed.inject(Auth).account.set({ passNumber: '000002', role: 'Teacher' });
    expect(portal.canClose(queue)).toBe(true);
    expect(portal.canClose({ ...queue, teacher: 'Другой' })).toBe(false);
    sessionStorage.setItem('queue-token', 'x.' + btoa(JSON.stringify({ sub: 7 })) + '.x');
    TestBed.inject(Auth).account.set({ passNumber: '000003', role: 'Headman' });
    expect(portal.canClose(queue)).toBe(true);
    expect(portal.canClose({ ...queue, groupIds: [9] })).toBe(false);
  });
});
