import { Component, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink, RouterLinkActive } from '@angular/router';
import { Api, Auth, Student, Queue, Entry, Catalog, message } from './api';
import { Management } from './management';
import { Brand } from './brand';
interface QueueStudent extends Student {
  position: number;
  joinedAt: string;
}
interface StudentQueue {
  id: number;
  title: string;
  subject: string;
  teacher: string;
}
interface TeacherLoad {
  teacher: string;
  totalStudents: number;
  queuesCount: number;
}
@Component({
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    RouterLink,
    RouterLinkActive,
    Brand,
    Management,
  ],
  templateUrl: './portal.html',
})
export class Portal implements OnInit, OnDestroy {
  auth = inject(Auth);
  private api = inject(Api);
  private route = inject(ActivatedRoute);
  private fb = inject(FormBuilder);
  section = this.route.snapshot.routeConfig?.path || 'queues';
  year = new Date().getFullYear();
  titles: Record<string, string> = {
    queues: 'Учебные очереди',
    students: 'Студенты',
    entries: 'Записи в очереди',
    reports: 'Отчёты',
    directory: 'Справочник',
    results: 'Результаты сдачи',
  };
  descriptions: Record<string, string> = {
    queues: 'Выберите очередь, чтобы посмотреть участников и записаться на сдачу.',
    students: 'Список студентов и учебных групп.',
    entries: 'Все записи студентов в учебные очереди.',
    reports: 'Записи студентов и нагрузка преподавателей.',
  };
  queues = signal<Queue[]>([]);
  students = signal<Student[]>([]);
  entries = signal<Entry[]>([]);
  loading = signal(true);
  error = signal('');
  notice = signal('');
  busy = signal(false);
  search = '';
  searchPlaceholders: Record<string, string> = {
    queues: 'По названию, предмету, преподавателю или кабинету…',
    students: 'По имени, фамилии или группе…',
    entries: 'По имени, фамилии, группе или названию очереди…',
  };
  filter = '';
  view: 'cards' | 'table' = 'cards';
  sortKey = 'title';
  descending = false;
  modal = signal<'queue' | 'student' | 'entry' | 'details' | 'grade' | null>(null);
  editing: Queue | null = null;
  pendingDelete = signal<{ path: string; label: string } | null>(null);
  queueForm = this.fb.nonNullable.group({
    title: [''],
    subjectId: [0, Validators.min(1)],
    teacherId: [0, Validators.min(1)],
    groupIds: [[] as number[], Validators.required],
    room: [''],
    opensAt: [''],
  });
  studentForm = this.fb.nonNullable.group({
    firstName: ['', Validators.required],
    lastName: ['', Validators.required],
    groupId: [0, Validators.min(1)],
    middleName: [''],
    passNumber: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
    password: ['', Validators.required],
  });
  entryForm = this.fb.nonNullable.group({
    queueId: [0, [Validators.min(1)]],
    taskId: [0, [Validators.min(1)]],
  });
  activeEntries = signal<Set<number>>(new Set());
  pendingClose = signal<Queue | null>(null);
  catalog = signal<Catalog>({ groups: [], subjects: [], tasks: [], teachers: [] });
  grading: Entry | null = null;
  gradeForm = this.fb.nonNullable.group({
    result: [1, [Validators.min(0), Validators.max(2)]],
    points: [0, Validators.min(0)],
    description: [''],
    startedAt: ['', Validators.required],
  });
  results = signal<
    {
      entryId: number;
      result: number;
      points: number | null;
      description: string | null;
      startedAt: string | null;
      finishedAt: string | null;
    }[]
  >([]);
  resultNames = ['Не сдано', 'Сдано', 'На доработку', 'Не успел'];
  get managesQueues() {
    return ['Admin', 'Headman', 'SubHeadman', 'Teacher'].includes(this.auth.account()?.role || '');
  }
  async openNow(q: Queue) {
    if (!this.managesQueues || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.post('queues/' + q.id + '/open', {});
      this.stopDetails();
      await this.refreshParticipants(this.detailVersion);
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
  status(q: Queue) {
    return q.isClosed
      ? 'Закрыта'
      : this.open(q)
        ? 'Открыта'
        : q.opensAt
          ? 'Скоро открытие'
          : 'Ожидает открытия';
  }
  ownGroup() {
    const student = this.student(this.auth.userId || 0);
    return this.catalog().groups.find((g) => g.name === student?.group);
  }
  adminStudent = 0;
  eligibleStudents(id: number) {
    const groups = this.catalog().groups.filter((g) => this.queue(id)?.groupIds.includes(g.id));
    return this.students().filter((s) => groups.some((g) => g.name === s.group));
  }
  private createEntry() {
    const data = this.entryForm.getRawValue();
    if (
      this.auth.admin &&
      !this.eligibleStudents(data.queueId).some((s) => s.id === this.adminStudent)
    )
      throw new Error('Выберите студента из группы этой очереди.');
    return this.api.post<Entry>(
      this.auth.admin ? 'entries/students/' + this.adminStudent : 'entries',
      data,
    );
  }
  get waitingCount() {
    return this.queues().filter((q) => !q.isClosed && !this.open(q)).length;
  }
  get openCount() {
    return this.queues().filter((q) => this.open(q)).length;
  }
  get visibleResults() {
    return this.auth.studentRole
      ? this.results().filter((r) => this.entryById(r.entryId)?.studentId === this.auth.userId)
      : this.results();
  }
  get passedCount() {
    return this.visibleResults.filter((r) => r.result === 1).length;
  }
  get filteredResults() {
    return this.visibleResults.filter((r) => {
      const e = this.entryById(r.entryId);
      return (
        (!this.filter || r.result === Number(this.filter)) &&
        this.matches([
          e ? this.studentName(e.studentId) : '',
          e ? this.queueName(e.queueId) : '',
          e ? this.taskName(e.taskId) : '',
          r.description || '',
        ])
      );
    });
  }
  canJoin(q: Queue) {
    if (this.auth.admin) return this.open(q);
    const group = this.ownGroup();
    return (
      this.auth.studentRole &&
      this.open(q) &&
      (group ? q.groupIds.includes(group.id) : this.queues().some((item) => item.id === q.id))
    );
  }
  canCancel(e: Entry) {
    return (
      this.activeEntries().has(e.id) &&
      (this.auth.admin || (this.auth.studentRole && e.studentId === this.auth.userId))
    );
  }
  canTeach(q: Queue) {
    const t = this.catalog().teachers.find((t) => t.id === this.auth.userId);
    return (
      this.auth.account()?.role === 'Teacher' &&
      (t
        ? q.teacher === t.lastName + ' ' + t.firstName
        : this.queues().some((item) => item.id === q.id))
    );
  }
  canClose(q: Queue) {
    if (!this.open(q) || !this.managesQueues) return false;
    if (this.auth.admin) return true;
    if (this.auth.account()?.role === 'Teacher') return this.canTeach(q);
    const group = this.ownGroup();
    return group ? q.groupIds.includes(group.id) : this.queues().some((item) => item.id === q.id);
  }
  tasksFor(queueId: number) {
    const q = this.queue(queueId);
    const subject = this.catalog().subjects.find((s) => s.name === q?.subject);
    return this.catalog().tasks.filter((t) => t.subjectId === subject?.id);
  }
  taskName(id: number) {
    return this.catalog().tasks.find((t) => t.id === id)?.name || 'Задание #' + id;
  }
  get allowedGroups() {
    const teacher = this.catalog().teachers.find(
      (t) => t.id === this.queueForm.controls.teacherId.value,
    );
    return teacher
      ? this.catalog().groups.filter((g) => teacher.groupIds.includes(g.id))
      : this.catalog().groups;
  }
  participantEntry(s: QueueStudent) {
    return this.entries().find(
      (e) =>
        e.queueId === this.selectedQueue()?.id && e.studentId === s.id && e.joinedAt === s.joinedAt,
    );
  }
  async closeQueue(q: Queue) {
    if (!this.canClose(q) || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.post('queues/' + q.id + '/close', {});
      this.pendingClose.set(null);
      this.stopDetails();
      void this.refreshParticipants(this.detailVersion);
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
  showGrade(e: Entry) {
    this.stopDetails();
    this.grading = e;
    this.gradeForm.reset({
      result: 1,
      points: 0,
      description: '',
      startedAt: new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 19),
    });
    this.error.set('');
    this.modal.set('grade');
  }
  async grade() {
    this.gradeForm.markAllAsTouched();
    if (this.gradeForm.invalid || !this.grading || this.busy()) return;
    const v = this.gradeForm.getRawValue();
    const max = this.catalog().tasks.find((t) => t.id === this.grading?.taskId)?.maxPoints || 0;
    if (v.points > max) {
      this.error.set('Максимальный балл: ' + max);
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.post('entries/' + this.grading.id + '/result', {
        ...v,
        startedAt: new Date(v.startedAt).toISOString(),
      });
      const q = this.selectedQueue();
      if (q) this.showDetails(q);
      else {
        this.modal.set(null);
        await this.load();
      }
      this.notice.set('Результат сохранён.');
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
  reportQueue = 0;
  reportStudent = 0;
  queueReport = signal<QueueStudent[] | null>(null);
  studentReport = signal<StudentQueue[] | null>(null);
  teacherReport = signal<TeacherLoad[] | null>(null);
  reportBusy = signal(false);
  private reportVersion = 0;
  ngOnInit() {
    if (this.auth.studentRole) this.reportStudent = this.auth.userId || 0;
    this.sortKey =
      this.section === 'students' ? 'lastName' : this.section === 'entries' ? 'joinedAt' : 'title';
    void this.load();
  }
  now = signal(Date.now());
  selectedQueue = signal<Queue | null>(null);
  participants = signal<QueueStudent[]>([]);
  participantsLoading = signal(false);
  participantsError = signal('');
  joined = signal('');
  private timer = setInterval(() => this.now.set(Date.now()), 100);
  private poll?: ReturnType<typeof setTimeout>;
  private detailVersion = 0;
  ngOnDestroy() {
    clearInterval(this.timer);
    this.stopDetails();
  }
  private stopDetails() {
    this.detailVersion++;
    clearTimeout(this.poll);
  }
  showDetails(q: Queue) {
    this.stopDetails();
    this.selectedQueue.set(q);
    this.participants.set([]);
    this.participantsLoading.set(true);
    this.participantsError.set('');
    this.error.set('');
    this.joined.set('');
    this.adminStudent = 0;
    this.entryForm.reset({ queueId: q.id, taskId: 0 });
    this.modal.set('details');
    void this.refreshParticipants(this.detailVersion);
  }
  private async refreshParticipants(version: number) {
    const q = this.selectedQueue();
    if (!q || version !== this.detailVersion) return;
    try {
      const [rows, queues, entries] = await Promise.all([
        this.api.get<QueueStudent[]>('reports/queues/' + q.id + '/students'),
        this.api.get<Queue[]>('queues'),
        this.api.get<Entry[]>('entries'),
      ]);
      if (version !== this.detailVersion) return;
      this.queues.set(queues);
      this.entries.set(entries);
      this.selectedQueue.set(queues.find((item) => item.id === q.id) || q);
      this.activeEntries.update((current) => {
        const next = new Set(current);
        for (const entry of entries.filter((e) => e.queueId === q.id)) {
          next.delete(entry.id);
          if (rows.some((r) => r.id === entry.studentId && r.joinedAt === entry.joinedAt))
            next.add(entry.id);
        }
        return next;
      });
      this.participants.set(rows);
      this.participantsError.set('');
    } catch (e) {
      if (version === this.detailVersion) this.participantsError.set(message(e));
    } finally {
      if (version === this.detailVersion) {
        this.participantsLoading.set(false);
        this.poll = setTimeout(() => void this.refreshParticipants(version), 1000);
      }
    }
  }
  preciseDate(value: string) {
    if (!value) return 'Не назначено';
    const d = new Date(this.utc(value));
    return (
      d.toLocaleDateString('ru-RU') +
      ' ' +
      d.toLocaleTimeString('ru-RU', { hour12: false }) +
      '.' +
      String(d.getMilliseconds()).padStart(3, '0')
    );
  }
  async join() {
    const q = this.selectedQueue();
    this.entryForm.markAllAsTouched();
    if (!q || !this.canJoin(q) || this.entryForm.invalid || this.busy()) return;
    if (!this.tasksFor(q.id).some((t) => t.id === this.entryForm.controls.taskId.value)) {
      this.error.set('Выберите задание по предмету очереди.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.joined.set('');
    const version = this.detailVersion;
    try {
      const entry = await this.createEntry();
      this.entries.update((rows) => [...rows.filter((e) => e.id !== entry.id), entry]);
      if (version === this.detailVersion) {
        this.joined.set(this.auth.admin ? 'Студент записан в очередь.' : 'Вы записаны в очередь.');
        this.stopDetails();
        void this.refreshParticipants(this.detailVersion);
      }
    } catch (e) {
      if (version === this.detailVersion) this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [q, s, e, catalog, results] = await Promise.all([
        this.api.get<Queue[]>('queues'),
        this.auth.admin ? this.api.get<Student[]>('students') : Promise.resolve([]),
        this.api.get<Entry[]>('entries'),
        this.api.get<Catalog>('catalog'),
        this.api.get<ReturnType<typeof this.results>>('entryresults'),
      ]);
      this.results.set(results);
      this.catalog.set(catalog);
      this.queues.set(q);
      this.students.set(s);
      this.entries.set(e);
      const reports = await Promise.all(
        q.map((queue) => this.api.get<QueueStudent[]>('reports/queues/' + queue.id + '/students')),
      );
      if (!this.auth.admin) {
        const known = new Map(reports.flat().map((r) => [r.id, r as Student]));
        const me = this.auth.account();
        if (this.auth.studentRole && me?.id && !known.has(me.id))
          known.set(me.id, {
            id: me.id,
            firstName: me.firstName || '',
            lastName: me.lastName || '',
            group: '',
          });
        this.students.set([...known.values()]);
      }
      this.activeEntries.set(
        new Set(
          e
            .filter((entry) =>
              reports[q.findIndex((queue) => queue.id === entry.queueId)]?.some(
                (r) => r.id === entry.studentId && r.joinedAt === entry.joinedAt,
              ),
            )
            .map((entry) => entry.id),
        ),
      );
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.loading.set(false);
    }
  }
  utc(v: string) {
    return /(?:Z|[+-]\d\d:\d\d)$/.test(v) ? v : v + 'Z';
  }
  date(v: string) {
    if (!v) return 'Не назначено';
    return new Date(this.utc(v)).toLocaleString('ru-RU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  open(q: Queue) {
    return !q.isClosed && this.now() >= new Date(this.utc(q.opensAt)).getTime();
  }
  entryById(id: number) {
    return this.entries().find((e) => e.id === id);
  }
  count(id: number) {
    return this.entries().filter((e) => e.queueId === id).length;
  }
  student(id: number) {
    return this.students().find((s) => s.id === id);
  }
  queue(id: number) {
    return this.queues().find((q) => q.id === id);
  }
  studentName(id: number) {
    const s = this.student(id);
    return s ? `${s.lastName} ${s.firstName}` : `Студент #${id}`;
  }
  queueName(id: number) {
    return this.queue(id)?.title || `Очередь #${id}`;
  }
  get groups() {
    return [...new Set(this.students().map((s) => s.group))].sort();
  }
  get subjects() {
    return [...new Set(this.queues().map((q) => q.subject))].sort();
  }
  get filteredQueues() {
    return this.sorted(
      this.queues().filter(
        (q) =>
          (!this.filter || q.subject === this.filter) &&
          this.matches([q.title, q.subject, q.teacher, q.room]),
      ),
    );
  }
  get filteredStudents() {
    return this.sorted(
      this.students().filter(
        (s) =>
          (!this.filter || s.group === this.filter) &&
          this.matches([s.firstName, s.lastName, s.group]),
      ),
    );
  }
  get filteredEntries() {
    return this.sorted(
      this.entries().filter(
        (e) =>
          (!this.filter || e.queueId === +this.filter) &&
          this.matches([
            this.studentName(e.studentId),
            this.queueName(e.queueId),
            this.student(e.studentId)?.group || '',
          ]),
      ),
    );
  }
  matches(values: string[]) {
    return values.join(' ').toLocaleLowerCase().includes(this.search.trim().toLocaleLowerCase());
  }
  sorted<T extends object>(rows: T[]): T[] {
    return [...rows].sort((a, b) => {
      const av = String((a as Record<string, unknown>)[this.sortKey] ?? ''),
        bv = String((b as Record<string, unknown>)[this.sortKey] ?? '');
      return av.localeCompare(bv, 'ru', { numeric: true }) * (this.descending ? -1 : 1);
    });
  }
  sort(key: string) {
    if (this.sortKey === key) this.descending = !this.descending;
    else {
      this.sortKey = key;
      this.descending = false;
    }
  }
  mark(key: string) {
    return this.sortKey === key ? (this.descending ? ' ↓' : ' ↑') : '';
  }
  showQueue(q?: Queue) {
    if (!this.managesQueues) return;
    this.error.set('');
    this.editing = q || null;
    let d = q?.opensAt ? new Date(this.utc(q.opensAt)) : new Date(Date.now() + 3600000);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    this.queueForm.reset({
      title: q?.title || '',
      subjectId: this.catalog().subjects.find((s) => s.name === q?.subject)?.id || 0,
      teacherId:
        this.catalog().teachers.find((t) => t.lastName + ' ' + t.firstName === q?.teacher)?.id ||
        (this.auth.account()?.role === 'Teacher' ? this.auth.userId || 0 : 0),
      groupIds: q?.groupIds || [],
      room: q?.room || '',
      opensAt: q?.opensAt ? local : '',
    });
    if (q) {
      this.queueForm.controls.subjectId.disable();
      this.queueForm.controls.groupIds.disable();
      this.queueForm.controls.teacherId.disable();
      if (q.isClosed || this.open(q)) this.queueForm.controls.opensAt.disable();
      else this.queueForm.controls.opensAt.enable();
    } else this.queueForm.enable();
    this.modal.set('queue');
  }
  showStudent() {
    if (!this.auth.admin) return;
    this.error.set('');
    this.studentForm.reset();
    this.modal.set('student');
  }
  showEntry(id = 0) {
    this.error.set('');
    this.adminStudent = 0;
    this.entryForm.reset({ queueId: id, taskId: 0 });
    this.modal.set('entry');
  }
  close() {
    if (!this.busy()) {
      this.stopDetails();
      this.modal.set(null);
      this.selectedQueue.set(null);
      this.error.set('');
    }
  }
  invalid(form: any, key: string) {
    return form.controls[key].touched && form.controls[key].invalid;
  }
  async save() {
    if (this.busy()) return;
    const kind = this.modal();
    if (!['queue', 'student', 'entry'].includes(kind || '')) return;
    const form =
      kind === 'queue' ? this.queueForm : kind === 'student' ? this.studentForm : this.entryForm;
    form.markAllAsTouched();
    if (form.invalid) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (kind === 'queue') {
        if (!this.managesQueues) throw new Error('Недостаточно прав.');
        const v = this.queueForm.getRawValue();
        const opensAt =
          this.editing && (this.editing.isClosed || this.open(this.editing))
            ? this.editing.opensAt
              ? this.utc(this.editing.opensAt)
              : null
            : v.opensAt
              ? new Date(v.opensAt).toISOString()
              : null;
        if (
          (!this.editing || opensAt !== this.utc(this.editing.opensAt)) &&
          opensAt &&
          new Date(opensAt).getTime() < Date.now()
        )
          throw new Error('Время открытия должно быть в будущем.');
        if (this.editing)
          await this.api.put('queues/' + this.editing.id, {
            title: v.title.trim(),
            room: v.room.trim(),
            opensAt,
          });
        else
          await this.api.post('queues', {
            ...v,
            title: v.title.trim(),
            subjectId: v.subjectId,
            teacherId: v.teacherId,
            groupIds: v.groupIds,
            room: v.room.trim(),
            opensAt,
          });
      } else if (kind === 'student') {
        if (!this.auth.admin) throw new Error('Нужны права администратора.');
        const v = this.studentForm.getRawValue();
        if ([v.firstName, v.lastName, v.passNumber, v.password].some((s) => !s.trim()))
          throw new Error('Заполните обязательные поля.');
        await this.api.post('students', {
          ...v,
          firstName: v.firstName.trim(),
          lastName: v.lastName.trim(),
          middleName: v.middleName.trim(),
        });
      } else {
        const q = this.queue(this.entryForm.controls.queueId.value);
        if (
          !q ||
          !this.canJoin(q) ||
          !this.tasksFor(q.id).some((t) => t.id === this.entryForm.controls.taskId.value)
        )
          throw new Error('Запись в эту очередь недоступна.');
        await this.createEntry();
      }
      this.modal.set(null);
      this.notice.set('Изменения сохранены.');
      this.clearReports();
      await this.load();
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
  askDelete(path: string, label: string) {
    this.error.set('');
    this.pendingDelete.set({ path, label });
  }
  async remove() {
    const d = this.pendingDelete();
    if (!d || this.busy()) return;
    this.busy.set(true);
    try {
      await this.api.delete(d.path);
      this.pendingDelete.set(null);
      this.notice.set('Удалено.');
      this.clearReports();
      await this.load();
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
  clearReports() {
    this.reportVersion++;
    this.queueReport.set(null);
    this.studentReport.set(null);
    this.teacherReport.set(null);
  }
  async report(kind: 'queue' | 'student' | 'teacher') {
    if (this.reportBusy()) return;
    this.error.set('');
    const version = ++this.reportVersion;
    this.reportBusy.set(true);
    try {
      if (kind === 'queue') {
        this.queueReport.set(null);
        const r = await this.api.get<QueueStudent[]>(
          'reports/queues/' + this.reportQueue + '/students',
        );
        if (version === this.reportVersion) this.queueReport.set(r);
      } else if (kind === 'student') {
        this.studentReport.set(null);
        const r = await this.api.get<StudentQueue[]>(
          'reports/students/' + this.reportStudent + '/queues',
        );
        if (version === this.reportVersion) this.studentReport.set(r);
      } else {
        this.teacherReport.set(null);
        const r = await this.api.get<TeacherLoad[]>('reports/teacher_load');
        if (version === this.reportVersion) this.teacherReport.set(r);
      }
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.reportBusy.set(false);
    }
  }
}
