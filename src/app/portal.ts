import { Component, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink, RouterLinkActive } from '@angular/router';
import { Api, Auth, Student, Queue, Entry, message } from './api';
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
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterLink, RouterLinkActive, Brand],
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
  };
  descriptions: Record<string, string> = {
    queues: 'Выберите очередь, чтобы посмотреть участников или записать студента.',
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
  modal = signal<'queue' | 'student' | 'entry' | 'details' | null>(null);
  editing: Queue | null = null;
  pendingDelete = signal<{ path: string; label: string } | null>(null);
  queueForm = this.fb.nonNullable.group({
    title: ['', Validators.required],
    subject: ['', Validators.required],
    teacher: ['', Validators.required],
    room: ['', Validators.required],
    opensAt: ['', Validators.required],
  });
  studentForm = this.fb.nonNullable.group({
    firstName: ['', Validators.required],
    lastName: ['', Validators.required],
    group: ['', Validators.required],
  });
  entryForm = this.fb.nonNullable.group({
    queueId: [0, [Validators.min(1)]],
    studentId: [0, [Validators.min(1)]],
  });
  reportQueue = 0;
  reportStudent = 0;
  queueReport = signal<QueueStudent[] | null>(null);
  studentReport = signal<StudentQueue[] | null>(null);
  teacherReport = signal<TeacherLoad[] | null>(null);
  reportBusy = signal(false);
  private reportVersion = 0;
  ngOnInit() {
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
    this.entryForm.reset({ queueId: q.id, studentId: 0 });
    this.modal.set('details');
    void this.refreshParticipants(this.detailVersion);
  }
  private async refreshParticipants(version: number) {
    const q = this.selectedQueue();
    if (!q || version !== this.detailVersion) return;
    try {
      const rows = await this.api.get<QueueStudent[]>('reports/queues/' + q.id + '/students');
      if (version !== this.detailVersion) return;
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
    if (!q || !this.open(q) || this.entryForm.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.joined.set('');
    const version = this.detailVersion;
    try {
      const entry = await this.api.post<Entry>('entries', {
        queueId: q.id,
        studentId: this.entryForm.controls.studentId.value,
      });
      this.entries.update((rows) => [
        ...rows.filter((e) => e.queueId !== entry.queueId || e.studentId !== entry.studentId),
        entry,
      ]);
      if (version === this.detailVersion) {
        this.joined.set('Вы записаны в очередь.');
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
      const [q, s, e] = await Promise.all([
        this.api.get<Queue[]>('queues'),
        this.api.get<Student[]>('students'),
        this.api.get<Entry[]>('entries'),
      ]);
      this.queues.set(q);
      this.students.set(s);
      this.entries.set(e);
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
    return new Date(this.utc(v)).toLocaleString('ru-RU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  open(q: Queue) {
    return this.now() >= new Date(this.utc(q.opensAt)).getTime();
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
    if (!this.auth.admin) return;
    this.error.set('');
    this.editing = q || null;
    let d = q ? new Date(this.utc(q.opensAt)) : new Date(Date.now() + 3600000);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    this.queueForm.reset({
      title: q?.title || '',
      subject: q?.subject || '',
      teacher: q?.teacher || '',
      room: q?.room || '',
      opensAt: local,
    });
    if (q) {
      this.queueForm.controls.subject.disable();
      this.queueForm.controls.teacher.disable();
      if (this.open(q)) this.queueForm.controls.opensAt.disable();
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
    this.entryForm.reset({ queueId: id, studentId: 0 });
    this.modal.set('entry');
  }
  close() {
    if (!this.busy()) {
      this.modal.set(null);
      this.error.set('');
    }
  }
  invalid(form: any, key: string) {
    return form.controls[key].touched && form.controls[key].invalid;
  }
  async save() {
    if (this.busy()) return;
    const kind = this.modal();
    const form =
      kind === 'queue' ? this.queueForm : kind === 'student' ? this.studentForm : this.entryForm;
    form.markAllAsTouched();
    if (form.invalid) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (kind === 'queue') {
        if (!this.auth.admin) throw new Error('Нужны права администратора.');
        const v = this.queueForm.getRawValue();
        if ([v.title, v.subject, v.teacher, v.room].some((s) => !s.trim()))
          throw new Error('Заполните все текстовые поля.');
        const opensAt =
          this.editing && this.open(this.editing)
            ? this.utc(this.editing.opensAt)
            : new Date(v.opensAt).toISOString();
        if (
          (!this.editing || opensAt !== this.utc(this.editing.opensAt)) &&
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
            subject: v.subject.trim(),
            teacher: v.teacher.trim(),
            room: v.room.trim(),
            opensAt,
          });
      } else if (kind === 'student') {
        if (!this.auth.admin) throw new Error('Нужны права администратора.');
        const v = this.studentForm.getRawValue();
        if (Object.values(v).some((s) => !s.trim())) throw new Error('Заполните все поля.');
        await this.api.post(
          'students',
          Object.fromEntries(Object.entries(v).map(([k, v]) => [k, v.trim()])),
        );
      } else {
        await this.api.post('entries', this.entryForm.getRawValue());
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
