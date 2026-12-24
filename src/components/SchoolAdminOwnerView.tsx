import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Headphones,
  Image as ImageIcon,
  KeyRound,
  Lock,
  MessageCircle,
  MinusCircle,
  Palette,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Ruler,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, uploadFile, uploadFilesBatch } from '../lib/api';
import { useI18n } from '../lib/i18n';
import {
  DEFAULT_SCHOOL_THEME,
  SCHOOL_THEME_PRESETS,
  getSchoolPortalUrl,
  resolveSafeUploadImageUrl,
  resolveSchoolTheme,
} from '../lib/schoolPwa';
import {
  YEAR_GROUP_PRESETS,
  decomposeYearGroupPresetId,
  inferYearGroupPresetFromNames,
  isValidYearGroupPresetId,
  resolveYearGroupPresetId,
  type AmericanStyle,
  type CurriculumSystemId,
  type NationalSecondaryStyle,
  type YearGroupPresetId,
} from '../lib/yearGroupPresets';
import { generateStudentCardsPdf, type StudentLoginCardItem } from '../lib/studentCardsPdf';
import { CollapsibleSection } from './CollapsibleSection';
import { FractionMathButtons, MathFormattedText } from './FractionMathButtons';
import { SchoolPortalModal } from './SchoolPortalModal';
import { OwnerCredentialsManager } from './OwnerCredentialsManager';
import { UserAvatar } from './UserAvatar';
import { MatchPairsEditor } from './MatchQuestionPlayer';
import {
  getAccessibleSubjectIds,
  getDepartmentSubjectIds,
  getHeadedDepartments,
  getHeadedSubjects,
  getHierarchyLabel,
  getHierarchyRank,
  getSupervisedStaffIds,
  isHeadOfDepartment,
  isHeadOfSubject,
} from '../lib/hierarchy';
import {
  assignPlaces,
  exportClassDashboardExcel,
  exportClassDashboardPDF,
} from '../lib/ranking';
import type {
  AnswerGroup,
  DemoCredentialsGrouped,
  Department,
  MatchPair,
  MathQuestion,
  OwnerAuditAlert,
  QuestionAssignment,
  RestrictedAccountSummary,
  School,
  SchoolClass,
  SchoolCreationRequest,
  Subject,
  Topic,
  UserProfile,
  UserRole,
  YearGroupConfig,
} from '../types';

interface BatchDraftItem {
  localId: string;
  imageFile: File | null;
  previewUrl: string | null;
  audioFile: File | null;
  title: string;
  topicId: string;
  stage: string;
  targetYearGroup: string;
  points: number;
  widthCm: string;
  standardsRaw: string;
  answerMode: 'short' | 'mcq' | 'explanation' | 'match';
  shortSlots: Array<{ prompt: string; answers: string }>;
  mcqOptions: string[];
  mcqCorrectIdx: number;
  matchPairs: MatchPair[];
  explanationPrompt: string;
  explanationText: string;
}

interface SchoolAdminOwnerViewProps {
  tab: 'schools' | 'questions' | 'teachers' | 'classroom';
  currentUser: UserProfile;
  schools: School[];
  classes: SchoolClass[];
  yearGroups?: YearGroupConfig[];
  departments: Department[];
  users: UserProfile[];
  subjects: Subject[];
  topics: Topic[];
  questions: MathQuestion[];
  questionAssignments?: QuestionAssignment[];
  schoolRequests?: SchoolCreationRequest[];
  ownerAuditAlerts?: OwnerAuditAlert[];
  restrictedAccounts?: RestrictedAccountSummary[];
  demoSchoolPresent?: boolean;
  demoCredentials?: DemoCredentialsGrouped | null;
  readOnly?: boolean;
  addOnly?: boolean;
  activeOwnerSchool?: School | null;
  isSchoolPortalApp?: boolean;
  onEnterSchool?: (school: School) => void;
  onInspectStaff?: (staff: UserProfile) => void;
  onRefresh: () => Promise<void>;
  onOpenZoom: (url: string) => void;
  onOpenMeasure: (url: string, tool: 'protractor' | 'ruler', widthCm?: number | null) => void;
  onOpenInboxWith: (userId: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const SchoolAdminOwnerView: React.FC<SchoolAdminOwnerViewProps> = ({
  tab,
  currentUser,
  schools,
  classes,
  yearGroups = [],
  departments,
  users,
  subjects,
  topics,
  questions,
  questionAssignments = [],
  schoolRequests = [],
  ownerAuditAlerts = [],
  restrictedAccounts = [],
  demoSchoolPresent = false,
  demoCredentials = null,
  readOnly = false,
  addOnly = false,
  activeOwnerSchool = null,
  isSchoolPortalApp = false,
  onEnterSchool,
  onInspectStaff,
  onRefresh,
  onOpenZoom,
  onOpenMeasure,
  onOpenInboxWith,
  onNotify,
}) => {
  const { lang } = useI18n();
  const canAdd = !readOnly || addOnly;
  const hideSubscriptionUi = Boolean(isSchoolPortalApp || activeOwnerSchool);
  const isTopicMath = (topicId?: string) => {
    const t = topics.find((item) => item.id === topicId);
    const s = subjects.find((item) => item.id === t?.subject_id);
    if (!t) return true;
    return (
      t.subject_id === 'sub-math' ||
      /\b(?:math|mathematics|algebra|geometry|fraction|arithmetic|number|index|indices|power|exponent)\b/i.test(
        `${s?.name || ''} ${t.name || ''}`,
      )
    );
  };
  // School form & customization
  const [schoolName, setSchoolName] = useState('');
  const [schoolDistrict, setSchoolDistrict] = useState('');
  const [schoolSystem, setSchoolSystem] = useState<CurriculumSystemId>('year_1_12');
  const [schoolAmericanStyle, setSchoolAmericanStyle] = useState<AmericanStyle>('grade');
  const [schoolNationalSecStyle, setSchoolNationalSecStyle] = useState<NationalSecondaryStyle>('highschool');
  const [uploadingLogoSchoolId, setUploadingLogoSchoolId] = useState<string | null>(null);
  const [appearanceSchool, setAppearanceSchool] = useState<School | null>(null);
  const [appearanceBgUrl, setAppearanceBgUrl] = useState<string | null>(null);
  const [appearancePrimary, setAppearancePrimary] = useState(DEFAULT_SCHOOL_THEME.primary);
  const [appearanceSecondary, setAppearanceSecondary] = useState(DEFAULT_SCHOOL_THEME.secondary);
  const [appearanceAccent, setAppearanceAccent] = useState(DEFAULT_SCHOOL_THEME.accent);
  const [uploadingBgImage, setUploadingBgImage] = useState(false);
  const [savingAppearance, setSavingAppearance] = useState(false);

  // Class & Year Group customization state
  const [className, setClassName] = useState('');
  const [classStage, setClassStage] = useState('Year 5');
  const [classYearGroup, setClassYearGroup] = useState('');
  const [classTeacherIds, setClassTeacherIds] = useState<string[]>([]);
  const [classSubjectIds, setClassSubjectIds] = useState<string[]>([]);
  const [customYgName, setCustomYgName] = useState('');
  const [editingYgId, setEditingYgId] = useState<string | null>(null);
  const [editingYgName, setEditingYgName] = useState('');
  const [ygSystem, setYgSystem] = useState<CurriculumSystemId>('year_1_12');
  const [ygAmericanStyle, setYgAmericanStyle] = useState<AmericanStyle>('grade');
  const [ygNationalSecStyle, setYgNationalSecStyle] = useState<NationalSecondaryStyle>('highschool');
  const [applyingYgPreset, setApplyingYgPreset] = useState(false);

  // Manage Class (Teachers, Subjects & Batch Students) Modal state
  const [managingClass, setManagingClass] = useState<SchoolClass | null>(null);
  const [manageClassName, setManageClassName] = useState('');
  const [manageClassStage, setManageClassStage] = useState('');
  const [manageClassYearGroup, setManageClassYearGroup] = useState('');
  const [manageClassTeacherIds, setManageClassTeacherIds] = useState<string[]>([]);
  const [manageClassSubjectIds, setManageClassSubjectIds] = useState<string[]>([]);
  const [manageClassStudentIds, setManageClassStudentIds] = useState<string[]>([]);
  const [manageClassStudentSearch, setManageClassStudentSearch] = useState('');
  const [manageClassStudentFilter, setManageClassStudentFilter] = useState<'all' | 'unassigned' | 'in_class'>('all');
  const [savingManageClass, setSavingManageClass] = useState(false);

  // Per-student custom subject assignment modal state
  const [subjectStudent, setSubjectStudent] = useState<UserProfile | null>(null);
  const [subjectStudentMode, setSubjectStudentMode] = useState<'inherit' | 'custom'>('inherit');
  const [subjectStudentIds, setSubjectStudentIds] = useState<string[]>([]);
  const [savingStudentSubjects, setSavingStudentSubjects] = useState(false);

  // Assign Teacher to Classes & Specific Students Modal state (Admins, HoDs, HoSs)
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignTargetTeacherId, setAssignTargetTeacherId] = useState('');
  const [assignDirectoryTeachers, setAssignDirectoryTeachers] = useState<
    Array<{
      id: string;
      full_name: string;
      role: UserRole;
      staff_title?: string;
      subject_ids?: string[];
    }>
  >([]);
  const [assignDirectoryClasses, setAssignDirectoryClasses] = useState<
    Array<{
      id: string;
      name: string;
      stage?: string;
      year_group?: string | null;
      teacher_id?: string;
      teacher_ids?: string[];
    }>
  >([]);
  const [assignDirectoryStudents, setAssignDirectoryStudents] = useState<
    Array<{
      id: string;
      full_name: string;
      username?: string;
      class_id?: string | null;
      year_group?: string | null;
      teacher_id?: string | null;
      assigned_teacher_ids?: string[];
    }>
  >([]);
  const [assignSelectedClassIds, setAssignSelectedClassIds] = useState<string[]>([]);
  const [assignSelectedStudentIds, setAssignSelectedStudentIds] = useState<string[]>([]);
  const [assignClassSearch, setAssignClassSearch] = useState('');
  const [assignStudentSearch, setAssignStudentSearch] = useState('');
  const [assignStudentClassFilter, setAssignStudentClassFilter] = useState<string>('all');

  // Register user form (Student / Parent / Teacher / Admin)
  const [newRole, setNewRole] = useState<UserRole>('teacher');
  const [newStaffTitle, setNewStaffTitle] = useState('Subject Teacher');
  const [newDepartmentId, setNewDepartmentId] = useState('');
  const [newName, setNewName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newSchoolId, setNewSchoolId] = useState(
    activeOwnerSchool?.id || currentUser.school_id || '',
  );
  useEffect(() => {
    setNewSchoolId(activeOwnerSchool?.id || currentUser.school_id || '');
  }, [activeOwnerSchool?.id, currentUser.school_id]);
  const [newClassId, setNewClassId] = useState('');
  const [newYearGroup, setNewYearGroup] = useState('');
  const [newStudentGender, setNewStudentGender] = useState<'' | 'male' | 'female'>('');
  const [newStudentTeacherId, setNewStudentTeacherId] = useState('');
  const [newTeacherSubjectIds, setNewTeacherSubjectIds] = useState<string[]>([]);
  const [subjectAssignmentMode, setSubjectAssignmentMode] = useState<'single' | 'multiple'>('single');
  const [newParentChildUsername, setNewParentChildUsername] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);

  // Department builder form
  const [deptName, setDeptName] = useState('');
  const [deptDesc, setDeptDesc] = useState('');
  const [deptHeadId, setDeptHeadId] = useState('');
  const [deptStaffIds, setDeptStaffIds] = useState<string[]>([]);
  const [creatingDept, setCreatingDept] = useState(false);

  // Class search & filters
  const [search, setSearch] = useState('');
  const [classroomFilterClassId, setClassroomFilterClassId] = useState<string>('all');
  const [classroomFilterYearGroup, setClassroomFilterYearGroup] = useState<string>('all');
  const [classroomFilterLoginStatus, setClassroomFilterLoginStatus] = useState<'all' | 'pending' | 'ready'>('all');

  // Excel Student Import state
  const [excelRows, setExcelRows] = useState<
    Array<{
      localId: string;
      full_name: string;
      class_id: string;
      class_name: string;
      year_group: string;
      gender: '' | 'male' | 'female';
      username: string;
      password: string;
    }>
  >([]);
  const [excelFileName, setExcelFileName] = useState('');
  const [excelDefaultClassId, setExcelDefaultClassId] = useState('');
  const [excelDefaultYearGroup, setExcelDefaultYearGroup] = useState('');
  const [excelParseError, setExcelParseError] = useState('');
  const [importingExcel, setImportingExcel] = useState(false);
  const [excelAutoGenerateCredentials, setExcelAutoGenerateCredentials] = useState(true);
  const [excelGeneratedCreds, setExcelGeneratedCreds] = useState<
    Array<{
      user_id: string;
      full_name: string;
      class_name: string;
      year_group: string;
      username: string;
      password: string;
    }>
  >([]);
  const [copiedGeneratedCreds, setCopiedGeneratedCreds] = useState(false);
  const [sessionStudentPasswords, setSessionStudentPasswords] = useState<Record<string, string>>({});
  const [generatingCardsPdf, setGeneratingCardsPdf] = useState(false);
  const [cardsPdfModalOpen, setCardsPdfModalOpen] = useState(false);
  const [deductModalOpen, setDeductModalOpen] = useState(false);
  const [deductScope, setDeductScope] = useState<'student' | 'class'>('student');
  const [deductStudentId, setDeductStudentId] = useState('');
  const [deductClassId, setDeductClassId] = useState('');
  const [deductPoints, setDeductPoints] = useState('10');
  const [deductReason, setDeductReason] = useState('');
  const [deductingPoints, setDeductingPoints] = useState(false);
  const [portalQrSchool, setPortalQrSchool] = useState<School | null>(null);
  const resolvedScopedSchool =
    activeOwnerSchool || schools.find((s) => s.id === currentUser.school_id) || null;
  const [cardsPdfPlatformUrl, setCardsPdfPlatformUrl] = useState(() => {
    const initialSchoolId = activeOwnerSchool?.id || currentUser.school_id;
    if (initialSchoolId && typeof window !== 'undefined') {
      return getSchoolPortalUrl(initialSchoolId);
    }
    return typeof window !== 'undefined' ? window.location.origin : '';
  });
  useEffect(() => {
    if (resolvedScopedSchool?.id && typeof window !== 'undefined') {
      setCardsPdfPlatformUrl(getSchoolPortalUrl(resolvedScopedSchool.id));
    }
  }, [resolvedScopedSchool?.id]);

  const activeSchoolPresetId: YearGroupPresetId | null = (() => {
    if (isValidYearGroupPresetId(resolvedScopedSchool?.year_group_preset)) {
      return resolvedScopedSchool.year_group_preset;
    }
    return inferYearGroupPresetFromNames(yearGroups.map((yg) => yg.name));
  })();

  useEffect(() => {
    if (!activeSchoolPresetId) return;
    const parts = decomposeYearGroupPresetId(activeSchoolPresetId);
    setYgSystem(parts.system);
    setYgAmericanStyle(parts.americanStyle);
    setYgNationalSecStyle(parts.nationalSecondaryStyle);
  }, [activeSchoolPresetId]);
  const [cardsPdfResetMissingPasswords, setCardsPdfResetMissingPasswords] = useState(false);

  // Owner Demo School, School Requests, Audit, Restrictions, and Teacher Bulk Import / Cards
  const [generatingDemo, setGeneratingDemo] = useState(false);
  const [removingDemo, setRemovingDemo] = useState(false);
  const [showDemoCreds, setShowDemoCreds] = useState(false);
  const [reviewingRequestId, setReviewingRequestId] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  const [reestablishTarget, setReestablishTarget] = useState<RestrictedAccountSummary | null>(null);
  const [reestablishUsername, setReestablishUsername] = useState('');
  const [reestablishEmail, setReestablishEmail] = useState('');
  const [reestablishPassword, setReestablishPassword] = useState('');
  const [reestablishSchoolId, setReestablishSchoolId] = useState('');
  const [savingReestablish, setSavingReestablish] = useState(false);

  const [teacherImportRows, setTeacherImportRows] = useState<
    Array<{
      localId: string;
      full_name: string;
      email: string;
      password: string;
      staff_title: string;
      subject_names: string;
    }>
  >([]);
  const [teacherImportFileName, setTeacherImportFileName] = useState('');
  const [teacherImportError, setTeacherImportError] = useState('');
  const [teacherAutoGenerateCreds, setTeacherAutoGenerateCreds] = useState(true);
  const [teacherImportDefaultDeptId, setTeacherImportDefaultDeptId] = useState('');
  const [importingTeachers, setImportingTeachers] = useState(false);
  const [teacherGeneratedCreds, setTeacherGeneratedCreds] = useState<
    Array<{
      user_id: string;
      full_name: string;
      email: string;
      username: string;
      password: string;
      staff_title: string;
      subject_names: string;
    }>
  >([]);
  const [copiedTeacherCreds, setCopiedTeacherCreds] = useState(false);
  const [sessionTeacherPasswords, setSessionTeacherPasswords] = useState<Record<string, string>>({});
  const [teacherCardsModalOpen, setTeacherCardsModalOpen] = useState(false);
  const [teacherCardsResetMissingPasswords, setTeacherCardsResetMissingPasswords] = useState(false);
  const [generatingTeacherCardsPdf, setGeneratingTeacherCardsPdf] = useState(false);

  // Set / Update student username & password modal state
  const [credStudent, setCredStudent] = useState<UserProfile | null>(null);
  const [credUsername, setCredUsername] = useState('');
  const [credPassword, setCredPassword] = useState('');
  const [credShowPassword, setCredShowPassword] = useState(false);
  const [savingCreds, setSavingCreds] = useState(false);

  // Subject form (Owner & Admin)
  const [subName, setSubName] = useState('');
  const [subIcon, setSubIcon] = useState('📚');
  const [subDesc, setSubDesc] = useState('');
  const [creatingSubject, setCreatingSubject] = useState(false);

  // Topic divider & edit form (Owner, Admin & Subject Teacher)
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [topicName, setTopicName] = useState('');
  const [topicIcon, setTopicIcon] = useState('📌');
  const [topicStage, setTopicStage] = useState('Primary & Lower Secondary');
  const [topicDesc, setTopicDesc] = useState('');
  const [creatingTopic, setCreatingTopic] = useState(false);
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [editTopicName, setEditTopicName] = useState('');
  const [editTopicIcon, setEditTopicIcon] = useState('');
  const [editTopicStage, setEditTopicStage] = useState('');
  const [editTopicDesc, setEditTopicDesc] = useState('');
  const [savingTopicEdit, setSavingTopicEdit] = useState(false);

  // Question builder form
  const [qTopicId, setQTopicId] = useState(topics[0]?.id || '');
  const [qStage, setQStage] = useState('Year 5');
  const [qTargetYearGroup, setQTargetYearGroup] = useState('');
  const [qTitle, setQTitle] = useState('');
  const [qPoints, setQPoints] = useState(10);
  const [qWidthCm, setQWidthCm] = useState('');
  const [qFile, setQFile] = useState<File | null>(null);
  const [qPreviewUrl, setQPreviewUrl] = useState<string | null>(null);
  const [qAudioFile, setQAudioFile] = useState<File | null>(null);
    const [qAudioPreviewUrl, setQAudioPreviewUrl] = useState<string | null>(null);
  const [qAnswerMode, setQAnswerMode] = useState<'short' | 'explanation' | 'mcq' | 'match'>('short');
  const [mcqOptions, setMcqOptions] = useState<string[]>(['', '', '', '']);
  const [mcqCorrectIdx, setMcqCorrectIdx] = useState<number>(0);
  const [matchPairs, setMatchPairs] = useState<MatchPair[]>([
    { left: '', right: '' },
    { left: '', right: '' },
  ]);
  const [explanationPartPrompt, setExplanationPartPrompt] = useState('');
  const [explanationModelText, setExplanationModelText] = useState('');
  const [qStandardsRaw, setQStandardsRaw] = useState('');
  const [newGroupPrompt, setNewGroupPrompt] = useState('');
  const [newGroupRaw, setNewGroupRaw] = useState('');
  const [answerGroups, setAnswerGroups] = useState<AnswerGroup[]>([]);
  const [qFilterSubject, setQFilterSubject] = useState('all');
  const [qFilterTopic, setQFilterTopic] = useState('all');
  const [qFilterOrigin, setQFilterOrigin] = useState<'all' | 'teachers' | 'shared_to_me' | 'owner' | 'mine'>('all');
  const [qFilterSchool, setQFilterSchool] = useState('all');
  const [qFilterTeacher, setQFilterTeacher] = useState('all');
  const [qSearchQuery, setQSearchQuery] = useState('');
  const [publishingQ, setPublishingQ] = useState(false);
  const [qPublishMode, setQPublishMode] = useState<'single' | 'batch'>('single');
  const [batchItems, setBatchItems] = useState<BatchDraftItem[]>([]);
  const [publishingBatch, setPublishingBatch] = useState(false);
  const [editingStdQId, setEditingStdQId] = useState<string | null>(null);
  const [draftStdInput, setDraftStdInput] = useState('');
  const [savingStd, setSavingStd] = useState(false);

  // Question assignment state (All, Class, Year Group, Selected Students) + Bulk Selection
  const [expandedSeenQId, setExpandedSeenQId] = useState<string | null>(null);
  const [expandedAssignQId, setExpandedAssignQId] = useState<string | null>(null);
  const [draftAssignScope, setDraftAssignScope] = useState<'none' | 'all' | 'class' | 'year_group' | 'selected'>('none');
  const [draftAssignClassId, setDraftAssignClassId] = useState<string>('');
  const [draftAssignYearGroup, setDraftAssignYearGroup] = useState<string>('');
  const [draftAssignStudentIds, setDraftAssignStudentIds] = useState<string[]>([]);
  const [savingAssign, setSavingAssign] = useState(false);

  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [bulkAssignScope, setBulkAssignScope] = useState<'none' | 'all' | 'class' | 'year_group' | 'selected'>('class');
  const [bulkAssignClassId, setBulkAssignClassId] = useState<string>('');
  const [bulkAssignYearGroup, setBulkAssignYearGroup] = useState<string>('');
  const [bulkAssignStudentIds, setBulkAssignStudentIds] = useState<string[]>([]);
  const [bulkAssignStudentSearch, setBulkAssignStudentSearch] = useState('');
  const [savingBulkAssign, setSavingBulkAssign] = useState(false);

  // Owner Send-to-Teachers Modal state
  const [shareModalQIds, setShareModalQIds] = useState<string[]>([]);
  const [shareTargetTeacherIds, setShareTargetTeacherIds] = useState<string[]>([]);
  const [shareTeacherSearch, setShareTeacherSearch] = useState('');
  const [shareTeacherSchoolFilter, setShareTeacherSchoolFilter] = useState('all');
  const [shareNote, setShareNote] = useState('');
  const [sendingShare, setSendingShare] = useState(false);
  const [revokingShareKey, setRevokingShareKey] = useState<string | null>(null);

  // Edit published question & answers modal state
  const [editingQuestion, setEditingQuestion] = useState<MathQuestion | null>(null);
  const [editQTitle, setEditQTitle] = useState('');
  const [editQTopicId, setEditQTopicId] = useState('');
  const [editQStage, setEditQStage] = useState('Year 5');
  const [editQYearGroup, setEditQYearGroup] = useState('');
  const [editQPoints, setEditQPoints] = useState(10);
  const [editQWidthCm, setEditQWidthCm] = useState('');
  const [editQStandardsRaw, setEditQStandardsRaw] = useState('');
  const [editQImageUrl, setEditQImageUrl] = useState('');
  const [editQNewImageFile, setEditQNewImageFile] = useState<File | null>(null);
  const [editQAudioUrl, setEditQAudioUrl] = useState<string | null>(null);
  const [editQAudioName, setEditQAudioName] = useState<string | null>(null);
  const [editQNewAudioFile, setEditQNewAudioFile] = useState<File | null>(null);
  const [editQMode, setEditQMode] = useState<'short' | 'explanation' | 'mcq' | 'match'>('short');
  const [editQShortSlots, setEditQShortSlots] = useState<Array<{ prompt: string; answers: string }>>([
    { prompt: '', answers: '' },
  ]);
  const [editQMcqOptions, setEditQMcqOptions] = useState<string[]>(['', '', '', '']);
  const [editQMcqCorrectIdx, setEditQMcqCorrectIdx] = useState<number>(0);
  const [editQMatchPairs, setEditQMatchPairs] = useState<MatchPair[]>([
    { left: '', right: '' },
    { left: '', right: '' },
  ]);
  const [editQExplanationPrompt, setEditQExplanationPrompt] = useState('');
  const [editQExplanationText, setEditQExplanationText] = useState('');
  const [savingQuestionEdit, setSavingQuestionEdit] = useState(false);

  useEffect(() => {
    if (tab === 'teachers') {
      setNewRole('teacher');
    } else if (tab === 'classroom') {
      setNewRole('student');
    }
  }, [tab]);

  useEffect(() => {
    if (!qFile) {
      setQPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(qFile);
    setQPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [qFile]);

  useEffect(() => {
    if (!qAudioFile) {
      setQAudioPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(qAudioFile);
    setQAudioPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [qAudioFile]);

  const students = users.filter((u) => u.role === 'student');
  const teachers = users.filter((u) => u.role === 'teacher');
  const admins = users.filter((u) => u.role === 'admin');
  const parents = users.filter((u) => u.role === 'parent');

  const isOwner = currentUser.role === 'owner';
  const isOwnerOrAdmin = isOwner || currentUser.role === 'admin';
  const isHoD = isHeadOfDepartment(currentUser, departments);
  const isHoS = isHeadOfSubject(currentUser, subjects);
  const actorRank = getHierarchyRank(currentUser, departments, subjects);
  const headedDepts = getHeadedDepartments(currentUser, departments);
  const headedSubjects = getHeadedSubjects(currentUser, subjects);
  const supervisedStaffIds = getSupervisedStaffIds(currentUser, users, departments, subjects);
  const canAssignTeachers = isOwnerOrAdmin || isHoD || isHoS;
  const assignableTeachers = isOwnerOrAdmin
    ? teachers
    : teachers.filter((t) => t.id === currentUser.id || supervisedStaffIds.has(t.id));
  const assignableTeacherIdSet = new Set(assignableTeachers.map((t) => t.id));

  const syncAssignSelectionsForTeacher = (
    tid: string,
    dirClasses: typeof assignDirectoryClasses,
    dirStudents: typeof assignDirectoryStudents,
  ) => {
    setAssignSelectedClassIds(
      dirClasses
        .filter((c) => c.teacher_id === tid || (Array.isArray(c.teacher_ids) && c.teacher_ids.includes(tid)))
        .map((c) => c.id),
    );
    setAssignSelectedStudentIds(
      dirStudents
        .filter(
          (st) =>
            st.teacher_id === tid ||
            (Array.isArray(st.assigned_teacher_ids) && st.assigned_teacher_ids.includes(tid)),
        )
        .map((st) => st.id),
    );
  };

  const openAssignTeacherModal = async (initialTeacherId?: string, presetClassId?: string) => {
    setAssignModalOpen(true);
    setAssignLoading(true);
    setAssignClassSearch('');
    setAssignStudentSearch('');
    setAssignStudentClassFilter(presetClassId || 'all');
    try {
      const data = await apiRequest<{
        teachers: typeof assignDirectoryTeachers;
        classes: typeof assignDirectoryClasses;
        students: typeof assignDirectoryStudents;
      }>('/api/staff/assignment-targets');
      const dirTeachers = data.teachers || [];
      const dirClasses = data.classes || [];
      const dirStudents = data.students || [];
      setAssignDirectoryTeachers(dirTeachers);
      setAssignDirectoryClasses(dirClasses);
      setAssignDirectoryStudents(dirStudents);
      const picked =
        (initialTeacherId && dirTeachers.some((t) => t.id === initialTeacherId) ? initialTeacherId : '') ||
        dirTeachers.find((t) => t.id !== currentUser.id)?.id ||
        dirTeachers[0]?.id ||
        '';
      setAssignTargetTeacherId(picked);
      if (picked) {
        syncAssignSelectionsForTeacher(picked, dirClasses, dirStudents);
      } else {
        setAssignSelectedClassIds([]);
        setAssignSelectedStudentIds([]);
      }
    } catch (err: any) {
      setAssignModalOpen(false);
      onNotify(
        err?.message || (lang === 'ar' ? 'تعذر تحميل قائمة الفصول والطلاب.' : 'Could not load classes and students.'),
        'error',
      );
    } finally {
      setAssignLoading(false);
    }
  };

  const handleSaveTeacherAssignments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTargetTeacherId) return;
    setAssignSaving(true);
    try {
      const res = await apiRequest<{ updated_classes: number; updated_students: number }>(
        '/api/staff/assign-teacher',
        {
          method: 'POST',
          body: JSON.stringify({
            teacher_id: assignTargetTeacherId,
            class_ids: assignSelectedClassIds,
            student_ids: assignSelectedStudentIds,
            mode: 'sync',
          }),
        },
      );
      const teacherName =
        assignDirectoryTeachers.find((t) => t.id === assignTargetTeacherId)?.full_name ||
        (lang === 'ar' ? 'المعلم' : 'teacher');
      setAssignModalOpen(false);
      onNotify(
        lang === 'ar'
          ? `تم حفظ تعيينات ${teacherName} (${res.updated_classes} فصل، ${res.updated_students} طالب).`
          : `Saved assignments for ${teacherName} (${res.updated_classes} class update(s), ${res.updated_students} student update(s)).`,
        'success',
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || (lang === 'ar' ? 'تعذر حفظ التعيينات.' : 'Could not save assignments.'), 'error');
    } finally {
      setAssignSaving(false);
    }
  };

  const editableSubjects =
    currentUser.role === 'teacher'
      ? subjects.filter((s) => getAccessibleSubjectIds(currentUser, departments, subjects, users).has(s.id))
      : subjects;
  const activeSubjectId =
    editableSubjects.find((s) => s.id === selectedSubjectId)?.id || editableSubjects[0]?.id || '';

  const createSchoolPresetId: YearGroupPresetId =
    resolveYearGroupPresetId({
      system: schoolSystem,
      americanStyle: schoolAmericanStyle,
      nationalSecondaryStyle: schoolNationalSecStyle,
    }) || 'y1_12';

  const selectedYgPresetId: YearGroupPresetId =
    resolveYearGroupPresetId({
      system: ygSystem,
      americanStyle: ygAmericanStyle,
      nationalSecondaryStyle: ygNationalSecStyle,
    }) || 'y1_12';

  const handleApplyYearGroupPreset = async () => {
    setApplyingYgPreset(true);
    try {
      const targetPreset = YEAR_GROUP_PRESETS[selectedYgPresetId];
      await apiRequest('/api/year-groups/apply-preset', {
        method: 'POST',
        body: JSON.stringify({
          school_id: resolvedScopedSchool?.id || undefined,
          preset: selectedYgPresetId,
        }),
      });
      onNotify(
        lang === 'ar'
          ? `تم تطبيق نظام ${targetPreset.shortAr} بنجاح (${targetPreset.names.length} صفوف).`
          : `Applied ${targetPreset.labelEn} (${targetPreset.names.length} year groups).`,
        'success',
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not apply year group preset.', 'error');
    } finally {
      setApplyingYgPreset(false);
    }
  };

  const renderCurriculumSelector = (opts: {
    system: CurriculumSystemId;
    setSystem: (val: CurriculumSystemId) => void;
    americanStyle: AmericanStyle;
    setAmericanStyle: (val: AmericanStyle) => void;
    nationalSecStyle: NationalSecondaryStyle;
    setNationalSecStyle: (val: NationalSecondaryStyle) => void;
    presetId: YearGroupPresetId;
    compact?: boolean;
  }) => {
    const presetMeta = YEAR_GROUP_PRESETS[opts.presetId];
    const systemButtons: Array<{ id: CurriculumSystemId; titleEn: string; titleAr: string; hintEn: string; hintAr: string }> = [
      { id: 'ig', titleEn: 'IG', titleAr: 'IG', hintEn: 'Year 1 – Year 6', hintAr: 'Year 1 – Year 6' },
      { id: 'year_1_12', titleEn: 'Year 1 – 12', titleAr: 'Year 1 – 12', hintEn: 'Full Year 1–12', hintAr: 'Year 1 – Year 12' },
      { id: 'american', titleEn: 'American', titleAr: 'أمريكي', hintEn: 'Grade or Stage', hintAr: 'Grade أو Stage' },
      { id: 'national', titleEn: 'National', titleAr: 'قومي', hintEn: 'Primary · Middle · Sec', hintAr: 'Primary · Middle · Sec' },
    ];

    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {systemButtons.map((btn) => {
            const active = opts.system === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => opts.setSystem(btn.id)}
                className={`rounded-lg border px-2 py-1.5 text-start transition cursor-pointer ${
                  active
                    ? 'border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-500/30'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <p className="text-[11px] font-bold leading-tight">
                  {lang === 'ar' ? btn.titleAr : btn.titleEn}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-500 leading-tight truncate">
                  {lang === 'ar' ? btn.hintAr : btn.hintEn}
                </p>
              </button>
            );
          })}
        </div>

        {opts.system === 'american' && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
            <span className="text-[11px] font-semibold text-slate-600">
              {lang === 'ar' ? 'التسمية:' : 'Naming:'}
            </span>
            {(['grade', 'stage'] as const).map((style) => (
              <button
                key={style}
                type="button"
                onClick={() => opts.setAmericanStyle(style)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  opts.americanStyle === style
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {style === 'grade'
                  ? lang === 'ar' ? 'Grade (1 – 12)' : 'Grade (Grade 1–12)'
                  : lang === 'ar' ? 'Stage (1 – 12)' : 'Stage (Stage 1–12)'}
              </button>
            ))}
          </div>
        )}

        {opts.system === 'national' && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
            <span className="text-[11px] font-semibold text-slate-600">
              {lang === 'ar' ? 'المرحلة الثانوية:' : 'Secondary Track:'}
            </span>
            {(['highschool', 'bachelor'] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => opts.setNationalSecStyle(sec)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  opts.nationalSecStyle === sec
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {sec === 'highschool'
                  ? lang === 'ar' ? 'High-school (1–3)' : 'High-school 1–3'
                  : lang === 'ar' ? 'Bachelor (1–3)' : 'Bachelor 1–3'}
              </button>
            ))}
          </div>
        )}

        <p className="text-[11px] font-medium text-teal-800 break-words">
          {lang === 'ar' ? presetMeta.summaryAr : presetMeta.summaryEn}
        </p>
      </div>
    );
  };

  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ school?: School; pending_approval?: boolean; message?: string }>(
        '/api/schools',
        {
          method: 'POST',
          body: JSON.stringify({
            name: schoolName,
            district: schoolDistrict,
            year_group_preset: createSchoolPresetId,
            curriculum_system: schoolSystem,
          }),
        },
      );
      setSchoolName('');
      setSchoolDistrict('');
      if (res?.pending_approval) {
        onNotify(
          lang === 'ar'
            ? 'تم إرسال طلب إنشاء المدرسة إلى مالك المنصة للموافقة عليه أولاً.'
            : 'School creation request sent to the Platform Owner for approval.',
          'info',
        );
      } else {
        onNotify(lang === 'ar' ? 'تم إنشاء المدرسة بنجاح!' : 'School created!', 'success');
      }
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleGenerateDemoSchool = async () => {
    if (!isOwner || readOnly) return;
    setGeneratingDemo(true);
    try {
      const res = await apiRequest<{
        subjects_count?: number;
        questions_count?: number;
        users_count?: number;
        classes_count?: number;
      }>('/api/owner/demo-school/generate', {
        method: 'POST',
        body: JSON.stringify({ reset: demoSchoolPresent }),
      });
      onNotify(
        lang === 'ar'
          ? `تم تجهيز المدرسة التجريبية (${res?.subjects_count || 9} مواد، ${res?.questions_count || 36} سؤالاً، ${res?.users_count || 29} حساباً في ${res?.classes_count || 4} فصول) دون المساس بأي بيانات حالية.`
          : `Demo school ready (${res?.subjects_count || 9} subjects, ${res?.questions_count || 36} questions, ${res?.users_count || 29} accounts across ${res?.classes_count || 4} classes) without affecting live data.`,
        'success',
      );
      setShowDemoCreds(true);
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not generate demo school.', 'error');
    } finally {
      setGeneratingDemo(false);
    }
  };

  const handleRemoveDemoSchool = async () => {
    if (!isOwner || readOnly) return;
    setRemovingDemo(true);
    try {
      await apiRequest('/api/owner/demo-school', { method: 'DELETE' });
      setShowDemoCreds(false);
      onNotify(
        lang === 'ar' ? 'تمت إزالة المدرسة التجريبية فقط.' : 'Demo school removed without affecting live data.',
        'info',
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not remove demo school.', 'error');
    } finally {
      setRemovingDemo(false);
    }
  };

  const handleApproveSchoolRequest = async (reqId: string) => {
    if (!isOwner || readOnly) return;
    setReviewingRequestId(reqId);
    try {
      await apiRequest(`/api/owner/school-requests/${reqId}/approve`, { method: 'POST' });
      onNotify(
        lang === 'ar' ? 'تمت الموافقة وإنشاء المدرسة.' : 'School request approved and created.',
        'success',
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not approve school request.', 'error');
    } finally {
      setReviewingRequestId(null);
    }
  };

  const handleRejectSchoolRequest = async (reqId: string) => {
    if (!isOwner || readOnly) return;
    setReviewingRequestId(reqId);
    try {
      await apiRequest(`/api/owner/school-requests/${reqId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReasons[reqId] || '' }),
      });
      onNotify(lang === 'ar' ? 'تم رفض طلب إنشاء المدرسة.' : 'School request rejected.', 'info');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not reject school request.', 'error');
    } finally {
      setReviewingRequestId(null);
    }
  };

  const openReestablishModal = (rec: RestrictedAccountSummary) => {
    setReestablishTarget(rec);
    setReestablishUsername(suggestUsernameFromName(rec.full_name, rec.school_name));
    setReestablishEmail(
      rec.role === 'student' ? '' : suggestUsernameFromName(rec.full_name, rec.school_name),
    );
    setReestablishPassword('');
    setReestablishSchoolId(rec.school_id || '');
  };

  const handleReestablishRestrictedUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reestablishTarget) return;
    setSavingReestablish(true);
    try {
      await apiRequest(`/api/owner/restricted-users/${reestablishTarget.id}/reestablish`, {
        method: 'POST',
        body: JSON.stringify({
          username: reestablishTarget.role === 'student' ? reestablishUsername.trim() : undefined,
          email: reestablishTarget.role !== 'student' ? reestablishEmail.trim() : undefined,
          password: reestablishPassword,
          school_id: reestablishSchoolId || undefined,
        }),
      });
      onNotify(
        lang === 'ar'
          ? `تمت إعادة تفعيل بيانات دخول ${reestablishTarget.full_name} بنجاح.`
          : `Re-established credentials for ${reestablishTarget.full_name}.`,
        'success',
      );
      setReestablishTarget(null);
      setReestablishPassword('');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not re-establish credentials.', 'error');
    } finally {
      setSavingReestablish(false);
    }
  };

  const yearGroupOptions = Array.from(
    new Set([
      ...yearGroups.map((yg) => yg.name),
      ...classes.map((c) => c.year_group || c.stage || '').filter(Boolean),
    ]),
  );

  const handleUploadSchoolLogo = async (schoolId: string, file: File | null) => {
    if (!file) return;
    if (file.type !== 'image/png' && !file.name.toLowerCase().endsWith('.png')) {
      onNotify('School logo must be a PNG image (.png).', 'error');
      return;
    }
    setUploadingLogoSchoolId(schoolId);
    try {
      const uploaded = await uploadFile(file);
      await apiRequest(`/api/schools/${schoolId}/logo`, {
        method: 'PATCH',
        body: JSON.stringify({ logo_url: uploaded.url }),
      });
      onNotify('School PNG logo updated!', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not update school logo.', 'error');
    } finally {
      setUploadingLogoSchoolId(null);
    }
  };

  const openSchoolAppearanceModal = (school: School) => {
    const theme = resolveSchoolTheme(school);
    setAppearanceSchool(school);
    setAppearanceBgUrl(resolveSafeUploadImageUrl(school.background_url));
    setAppearancePrimary(theme.primary);
    setAppearanceSecondary(theme.secondary);
    setAppearanceAccent(theme.accent);
  };

  const handleUploadSchoolBackground = async (file: File | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    const okType =
      file.type === 'image/png' ||
      file.type === 'image/jpeg' ||
      file.type === 'image/webp' ||
      /\.(png|jpe?g|webp)$/i.test(lower);
    if (!okType) {
      onNotify(
        lang === 'ar'
          ? 'صورة الخلفية يجب أن تكون PNG أو JPG أو WEBP.'
          : 'Background image must be a PNG, JPG, or WEBP file.',
        'error',
      );
      return;
    }
    setUploadingBgImage(true);
    try {
      const uploaded = await uploadFile(file);
      setAppearanceBgUrl(uploaded.url);
      onNotify(
        lang === 'ar' ? 'تم رفع صورة الخلفية. اضغط حفظ لتطبيقها.' : 'Background uploaded! Click Save Appearance to apply.',
        'success',
      );
    } catch (err: any) {
      onNotify(err.message || 'Could not upload background image.', 'error');
    } finally {
      setUploadingBgImage(false);
    }
  };

  const handleSaveSchoolAppearance = async () => {
    if (!appearanceSchool) return;
    setSavingAppearance(true);
    try {
      await apiRequest(`/api/schools/${appearanceSchool.id}/appearance`, {
        method: 'PATCH',
        body: JSON.stringify({
          background_url: appearanceBgUrl || null,
          theme_primary: appearancePrimary,
          theme_secondary: appearanceSecondary,
          theme_accent: appearanceAccent,
        }),
      });
      onNotify(
        lang === 'ar'
          ? `تم تحديث مظهر وخلفية تطبيق ${appearanceSchool.name}!`
          : `Saved custom background and theme for ${appearanceSchool.name}!`,
        'success',
      );
      setAppearanceSchool(null);
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not save school customization.', 'error');
    } finally {
      setSavingAppearance(false);
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/classes', {
        method: 'POST',
        body: JSON.stringify({
          name: className,
          stage: classStage,
          year_group: classYearGroup || classStage,
          ...(isOwnerOrAdmin
            ? {
                school_id: newSchoolId || undefined,
                teacher_ids: classTeacherIds,
                subject_ids: classSubjectIds,
              }
            : {}),
        }),
      });
      setClassName('');
      setClassYearGroup('');
      setClassTeacherIds([]);
      setClassSubjectIds([]);
      onNotify(lang === 'ar' ? 'تم إنشاء الفصل بنجاح!' : 'Class created!', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const openManageClassModal = (c: SchoolClass) => {
    setManagingClass(c);
    setManageClassName(c.name);
    setManageClassStage(c.stage || '');
    setManageClassYearGroup(c.year_group || '');
    const teacherIdSet = new Set(teachers.map((t) => t.id));
    const initialTeachers =
      Array.isArray(c.teacher_ids) && c.teacher_ids.length > 0
        ? c.teacher_ids.filter((id) => teacherIdSet.has(id))
        : c.teacher_id && teacherIdSet.has(c.teacher_id)
          ? [c.teacher_id]
          : [];
    setManageClassTeacherIds(initialTeachers);
    setManageClassSubjectIds(Array.isArray(c.subject_ids) ? c.subject_ids : []);
    setManageClassStudentIds(students.filter((s) => s.class_id === c.id).map((s) => s.id));
    setManageClassStudentSearch('');
    setManageClassStudentFilter('all');
  };

  const handleSaveManageClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managingClass) return;
    setSavingManageClass(true);
    try {
      await apiRequest(`/api/classes/${managingClass.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: manageClassName.trim(),
          stage: manageClassStage.trim(),
          year_group: manageClassYearGroup.trim() || null,
          teacher_ids: manageClassTeacherIds,
          subject_ids: manageClassSubjectIds,
          student_ids: manageClassStudentIds,
        }),
      });
      setManagingClass(null);
      onNotify(
        lang === 'ar' ? 'تم تحديث بيانات ومعلمي ومواد وطلاب الفصل.' : 'Updated class teachers, subjects, and students.',
        'success',
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not update class.', 'error');
    } finally {
      setSavingManageClass(false);
    }
  };

  const openStudentSubjectsModal = (s: UserProfile) => {
    const customIds = Array.isArray(s.subject_ids) ? s.subject_ids : [];
    const cls = classes.find((c) => c.id === s.class_id);
    setSubjectStudent(s);
    if (customIds.length > 0) {
      setSubjectStudentMode('custom');
      setSubjectStudentIds(customIds);
    } else {
      setSubjectStudentMode('inherit');
      setSubjectStudentIds(Array.isArray(cls?.subject_ids) ? cls!.subject_ids! : []);
    }
  };

  const handleSaveStudentSubjects = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectStudent) return;
    if (subjectStudentMode === 'custom' && subjectStudentIds.length === 0) {
      onNotify(
        lang === 'ar'
          ? 'اختر مادة واحدة على الأقل أو اختر اتباع مواد الفصل.'
          : 'Select at least one subject, or choose Follow Class Subjects.',
        'error',
      );
      return;
    }
    setSavingStudentSubjects(true);
    try {
      await apiRequest(`/api/users/${subjectStudent.id}/student-subjects`, {
        method: 'PATCH',
        body: JSON.stringify({
          subject_ids: subjectStudentMode === 'inherit' ? [] : subjectStudentIds,
        }),
      });
      setSubjectStudent(null);
      onNotify(
        lang === 'ar' ? 'تم حفظ مواد الطالب بنجاح.' : 'Updated student subject assignment.',
        'success',
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not update student subjects.', 'error');
    } finally {
      setSavingStudentSubjects(false);
    }
  };

  const downloadStudentExcelTemplate = () => {
    const sampleClass = classes[0]?.name || 'Stage 5 Maths';
    const sampleYg = yearGroupOptions[0] || 'Year 5';
    const sampleRows = [
      {
        'Full Name': 'Amina Hassan',
        Gender: 'Female',
        Class: sampleClass,
        'Year Group': sampleYg,
        Username: '',
        Password: '',
      },
      {
        'Full Name': 'Omar Khalid',
        Gender: 'Male',
        Class: sampleClass,
        'Year Group': sampleYg,
        Username: 'omar.k5',
        Password: 'Password123',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    ws['!cols'] = [{ wch: 24 }, { wch: 12 }, { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Students');
    XLSX.writeFile(wb, 'students-import-template.xlsx');
  };

  const handleExcelFileChange = async (file: File | null) => {
    if (!file) return;
    setExcelParseError('');
    try {
      if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
        const form = new FormData();
        form.append('file', file);
        form.append('role', 'student');
        const parsedRes = await apiRequest<{
          rows: Array<{
            full_name: string;
            username?: string;
            password?: string;
            class_name?: string;
            year_group?: string;
            gender?: 'male' | 'female';
          }>;
        }>('/api/users/parse-roster-file', { method: 'POST', body: form });
        const parsed = (parsedRes.rows || []).map((row, idx) => {
          const matchedClass = row.class_name
            ? classes.find((c) => c.name.trim().toLowerCase() === row.class_name!.trim().toLowerCase())
            : undefined;
          return {
            localId: `pdf-stu-${idx}-${Math.random().toString(36).slice(2, 7)}`,
            full_name: row.full_name,
            class_id: matchedClass?.id || '',
            class_name: matchedClass ? '' : row.class_name || '',
            year_group: row.year_group || '',
            gender: row.gender === 'male' || row.gender === 'female' ? row.gender : ('' as '' | 'male' | 'female'),
            username: (row.username || '').toLowerCase().replace(/[^a-z0-9_.@-]/g, ''),
            password: row.password || '',
          };
        });
        if (parsed.length === 0) {
          setExcelParseError(
            lang === 'ar'
              ? 'لم يتم العثور على أسماء طلاب داخل ملف PDF.'
              : 'Could not extract student names from this PDF file.',
          );
          return;
        }
        setExcelRows(parsed);
        setExcelFileName(file.name);
        onNotify(
          lang === 'ar'
            ? `تم استخراج ${parsed.length} طالب من ملف PDF (${file.name}).`
            : `Loaded ${parsed.length} student(s) from PDF (${file.name}).`,
          'info',
        );
        return;
      }

      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheetName = wb.SheetNames[0];
      if (!firstSheetName) {
        setExcelParseError('This spreadsheet has no sheets.');
        return;
      }
      const sheet = wb.Sheets[firstSheetName];
      const rawRecords = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      if (rawRecords.length === 0) {
        setExcelParseError('The spreadsheet is empty. Add at least one student row.');
        return;
      }

      const normKey = (k: string) => k.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      const pickField = (rec: Record<string, unknown>, candidates: string[]): string => {
        for (const [key, val] of Object.entries(rec)) {
          if (candidates.includes(normKey(key))) {
            return String(val ?? '').trim();
          }
        }
        return '';
      };

      const parsed: typeof excelRows = [];
      for (let i = 0; i < rawRecords.length; i += 1) {
        const rec = rawRecords[i];
        const fullName = pickField(rec, [
          'fullname',
          'name',
          'studentname',
          'student',
          'studentfullname',
          'الاسمالكامل',
          'الاسم',
          'اسمالطالب',
          'الطالب',
          'اسمالكاملللطالب',
        ]);
        if (!fullName) {
          const allEmpty = Object.values(rec).every((v) => String(v ?? '').trim() === '');
          if (allEmpty) continue;
          continue;
        }
        const rawClassLabel = pickField(rec, [
          'class',
          'classname',
          'classroom',
          'section',
          'الفصل',
          'اسمالفصل',
          'الصف',
          'الشعبة',
        ]);
        const isPlaceholderClass = [
          'default class',
          'unassigned',
          'no class',
          'none',
          'n/a',
          '-',
          'فصل افتراضي',
          'بدون فصل',
          'غير محدد',
        ].includes(rawClassLabel.toLowerCase());
        const classLabel = isPlaceholderClass ? '' : rawClassLabel;
        const matchedClass = classLabel
          ? classes.find((c) => c.name.trim().toLowerCase() === classLabel.toLowerCase())
          : undefined;
        const yg = pickField(rec, [
          'yeargroup',
          'year',
          'grade',
          'stage',
          'السنةالدراسية',
          'المرحلة',
          'المرحلةالدراسية',
          'الصفالدراسي',
        ]);
        const username = pickField(rec, [
          'username',
          'user',
          'login',
          'studentusername',
          'اسممستخدم',
          'اسمالمستخدم',
          'اسمالدخول',
        ])
          .toLowerCase()
          .replace(/[^a-z0-9_.@-]/g, '');
        const password = pickField(rec, [
          'password',
          'pass',
          'passcode',
          'كلمةالمرور',
          'كلمةالسر',
          'الرقمالسري',
        ]);
        const rawGender = pickField(rec, ['gender', 'sex', 'boygirl', 'الجنس', 'النوع'])
          .trim()
          .toLowerCase();
        const gender: '' | 'male' | 'female' =
          ['m', 'male', 'boy', 'b', 'he', 'ذكر', 'ولد', 'بنين', 'طالب'].includes(rawGender)
            ? 'male'
            : ['f', 'female', 'girl', 'g', 'she', 'أنثى', 'انثى', 'بنت', 'بنات', 'طالبة'].includes(rawGender)
              ? 'female'
              : '';
        parsed.push({
          localId: `xl-${i}-${Math.random().toString(36).slice(2, 7)}`,
          full_name: fullName,
          class_id: matchedClass?.id || '',
          class_name: matchedClass ? '' : classLabel,
          year_group: yg,
          gender,
          username,
          password,
        });
      }

      if (parsed.length === 0) {
        setExcelParseError(
          'Could not find a "Full Name" / "الاسم" column. Download the template to check column names.',
        );
        return;
      }
      if (parsed.length > 300) {
        setExcelParseError('Spreadsheets are limited to 300 students per import.');
        return;
      }
      setExcelRows(parsed);
      setExcelFileName(file.name);
      onNotify(`Loaded ${parsed.length} student row(s) from ${file.name}.`, 'info');
    } catch {
      setExcelParseError('Could not read this file. Upload a valid .xlsx, .xls, .csv, or .pdf roster file.');
    }
  };

  const handleImportExcelStudents = async () => {
    if (excelRows.length === 0) return;
    setImportingExcel(true);
    try {
      const res = await apiRequest<{
        created_count: number;
        users: UserProfile[];
        generated_credentials?: Array<{
          user_id: string;
          full_name: string;
          class_name: string;
          year_group: string;
          username: string;
          password: string;
        }>;
      }>('/api/users/bulk-students', {
        method: 'POST',
        body: JSON.stringify({
          default_class_id: excelDefaultClassId || null,
          default_year_group: excelDefaultYearGroup || null,
          auto_generate_credentials: excelAutoGenerateCredentials,
          students: excelRows.map((r) => {
            const trimmedUser = r.username.trim();
            const hasPassword = Boolean(r.password);
            const hasFullLogin = Boolean(trimmedUser && hasPassword);
            return {
              full_name: r.full_name.trim(),
              class_id: r.class_id || null,
              class_name:
                !r.class_id && !excelDefaultClassId && r.class_name ? r.class_name.trim() : null,
              year_group: r.year_group.trim() || null,
              gender: r.gender || null,
              username: excelAutoGenerateCredentials ? trimmedUser || null : hasFullLogin ? trimmedUser : null,
              password: excelAutoGenerateCredentials ? r.password || null : hasFullLogin ? r.password : null,
            };
          }),
        }),
      });
      const generatedList = res.generated_credentials || [];
      const pwMap: Record<string, string> = {};
      generatedList.forEach((item) => {
        if (item.user_id && item.password) {
          pwMap[item.user_id] = item.password;
        }
      });
      excelRows.forEach((r) => {
        if (r.username.trim() && r.password) {
          const matchedUser = (res.users || []).find(
            (u) => u.username?.toLowerCase() === r.username.trim().toLowerCase(),
          );
          if (matchedUser) {
            pwMap[matchedUser.id] = r.password;
          }
        }
      });
      if (Object.keys(pwMap).length > 0) {
        setSessionStudentPasswords((prev) => ({ ...prev, ...pwMap }));
      }
      const pendingAdded = (res.users || []).filter(
        (u) => u.credentials_pending || !u.username,
      ).length;
      setExcelRows([]);
      setExcelFileName('');
      setExcelParseError('');
      setExcelGeneratedCreds(generatedList);
      setCopiedGeneratedCreds(false);
      if (generatedList.length > 0 && pendingAdded === 0) {
        onNotify(
          lang === 'ar'
            ? `تم استيراد ${res.created_count} طالب وإنشاء ${generatedList.length} حساب (اسم مستخدم وكلمة مرور) بنجاح! يمكنك تحميل الجدول أو بطاقات PDF الآن.`
            : `Imported ${res.created_count} student(s) and generated ${generatedList.length} username & password login(s)! Download Excel or Cards PDF below.`,
          'success',
        );
      } else if (pendingAdded > 0) {
        setClassroomFilterLoginStatus('pending');
        onNotify(
          lang === 'ar'
            ? `تم استيراد ${res.created_count} طالب! ${pendingAdded} بدون بيانات دخول — اضغط "إضافة بيانات دخول" بجانب كل طالب بالأسفل.`
            : `Imported ${res.created_count} student(s)! ${pendingAdded} need a username & password — click "Add Login" next to each student below.`,
          'success',
        );
      } else {
        onNotify(
          lang === 'ar'
            ? `تم استيراد ${res.created_count} طالب من ملف الإكسل!`
            : `Imported ${res.created_count} student(s) from spreadsheet!`,
          'success',
        );
      }
      await onRefresh();
    } catch (err: any) {
      onNotify(
        err.message ||
          (lang === 'ar'
            ? 'تعذر استيراد الطلاب من ملف الإكسل.'
            : 'Could not import students from spreadsheet.'),
        'error',
      );
    } finally {
      setImportingExcel(false);
    }
  };

  const getCardsBranding = () => {
    const resolvedSchool =
      activeOwnerSchool ||
      schools.find((s) => s.id === (newSchoolId || currentUser.school_id)) ||
      null;
    return {
      schoolId: resolvedSchool?.id || currentUser.school_id || null,
      schoolName: resolvedSchool?.name || currentUser.school_name || null,
      schoolLogoUrl: resolvedSchool?.logo_url || null,
      schoolBackgroundUrl: resolvedSchool?.background_url || null,
      schoolThemePrimary: resolvedSchool?.theme_primary || null,
      schoolThemeSecondary: resolvedSchool?.theme_secondary || null,
      schoolThemeAccent: resolvedSchool?.theme_accent || null,
    };
  };

  const handleDownloadGeneratedCardsPdf = async () => {
    if (excelGeneratedCreds.length === 0) return;
    setGeneratingCardsPdf(true);
    try {
      const branding = getCardsBranding();
      const platformUrl =
        (cardsPdfPlatformUrl || (typeof window !== 'undefined' ? window.location.origin : '')).trim() ||
        'https://campfire.education';
      await generateStudentCardsPdf({
        cards: excelGeneratedCreds.map((c) => ({
          full_name: c.full_name,
          year_group: c.year_group,
          class_name: c.class_name,
          username: c.username,
          password: c.password,
        })),
        platformUrl,
        schoolName: branding.schoolName,
        schoolLogoUrl: branding.schoolLogoUrl,
        schoolBackgroundUrl: branding.schoolBackgroundUrl,
        schoolThemePrimary: branding.schoolThemePrimary,
        schoolThemeSecondary: branding.schoolThemeSecondary,
        schoolThemeAccent: branding.schoolThemeAccent,
        lang,
        filename: `student-login-cards-${new Date().toISOString().slice(0, 10)}.pdf`,
      });
      onNotify(
        lang === 'ar'
          ? `تم إنشاء ملف PDF لبطاقات ${excelGeneratedCreds.length} طالب مع رمز QR.`
          : `Downloaded PDF login cards for ${excelGeneratedCreds.length} student(s) with QR code.`,
        'success',
      );
    } catch (err: any) {
      onNotify(
        err?.message || (lang === 'ar' ? 'تعذر إنشاء ملف PDF للبطاقات.' : 'Could not generate cards PDF.'),
        'error',
      );
    } finally {
      setGeneratingCardsPdf(false);
    }
  };

  const downloadGeneratedCredentialsExcel = () => {
    if (excelGeneratedCreds.length === 0) return;
    const rows = excelGeneratedCreds.map((c) => ({
      'Full Name': c.full_name,
      Class: c.class_name || '',
      'Year Group': c.year_group || '',
      Username: c.username,
      Password: c.password,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 24 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Student Logins');
    XLSX.writeFile(wb, 'student-generated-logins.xlsx');
  };

  const copyAllGeneratedCredentials = async () => {
    if (excelGeneratedCreds.length === 0) return;
    const lines = excelGeneratedCreds.map(
      (c) => `${c.full_name} | Username: ${c.username} | Password: ${c.password}${c.class_name ? ` | Class: ${c.class_name}` : ''}`,
    );
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedGeneratedCreds(true);
      onNotify(
        lang === 'ar' ? 'تم نسخ جميع بيانات الدخول.' : 'Copied all generated student logins.',
        'success',
      );
    } catch {
      onNotify(
        lang === 'ar' ? 'تعذر النسخ التلقائي — استخدم زر تنزيل الإكسل.' : 'Copy failed — download the Excel file instead.',
        'error',
      );
    }
  };

  const downloadTeacherExcelTemplate = () => {
    const sampleRows = [
      {
        'Full Name': 'Laila Farouk',
        Title: 'Subject Teacher',
        Subjects: 'English, Arabic',
        Email: '',
        Password: '',
      },
      {
        'Full Name': 'Karim Mansour',
        Title: 'Head of Subject',
        Subjects: 'Mathematics',
        Email: `karim.mansour@${getSchoolInitials(getCardsBranding().schoolName)}.com`,
        Password: 'Password123',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    ws['!cols'] = [{ wch: 24 }, { wch: 20 }, { wch: 24 }, { wch: 28 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Teachers');
    XLSX.writeFile(wb, 'teachers-import-template.xlsx');
  };

  const handleTeacherFileChange = async (file: File | null) => {
    if (!file) return;
    setTeacherImportError('');
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('role', 'teacher');
      const parsedRes = await apiRequest<{
        rows: Array<{
          full_name: string;
          email?: string;
          username?: string;
          password?: string;
          staff_title?: string;
          subject_names?: string;
        }>;
      }>('/api/users/parse-roster-file', { method: 'POST', body: form });

      const rows = (parsedRes.rows || []).map((r, idx) => ({
        localId: `tch-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        full_name: r.full_name,
        email: r.email || r.username || '',
        password: r.password || '',
        staff_title: r.staff_title || 'Subject Teacher',
        subject_names: r.subject_names || '',
      }));

      if (rows.length === 0) {
        setTeacherImportError(
          lang === 'ar'
            ? 'تعذر العثور على أسماء معلمين داخل الملف. استخدم ملف إكسل أو PDF يحتوي على أسماء المعلمين.'
            : 'Could not extract any teacher names from this file.',
        );
        return;
      }

      setTeacherImportRows(rows);
      setTeacherImportFileName(file.name);
      onNotify(
        lang === 'ar'
          ? `تمت قراءة ${rows.length} معلم من ${file.name}.`
          : `Loaded ${rows.length} teacher row(s) from ${file.name}.`,
        'info',
      );
    } catch (err: any) {
      setTeacherImportError(
        err?.message ||
          (lang === 'ar' ? 'تعذر قراءة ملف المعلمين.' : 'Could not parse this teacher roster file.'),
      );
    }
  };

  const handleImportBulkTeachers = async () => {
    if (teacherImportRows.length === 0) return;
    setImportingTeachers(true);
    try {
      const res = await apiRequest<{
        created_count: number;
        users: UserProfile[];
        generated_credentials?: Array<{
          user_id: string;
          full_name: string;
          email: string;
          username: string;
          password: string;
          staff_title: string;
          subject_names: string;
        }>;
      }>('/api/users/bulk-teachers', {
        method: 'POST',
        body: JSON.stringify({
          default_school_id: newSchoolId || resolvedScopedSchool?.id || currentUser.school_id || null,
          default_department_id: teacherImportDefaultDeptId || null,
          auto_generate_credentials: teacherAutoGenerateCreds,
          teachers: teacherImportRows.map((r) => ({
            full_name: r.full_name.trim(),
            email: r.email.trim() || undefined,
            password: r.password || undefined,
            staff_title: r.staff_title.trim() || 'Subject Teacher',
            subject_names: r.subject_names.trim() || undefined,
          })),
        }),
      });
      const generated = res.generated_credentials || [];
      const pwMap: Record<string, string> = {};
      generated.forEach((g) => {
        if (g.user_id && g.password) pwMap[g.user_id] = g.password;
      });
      if (Object.keys(pwMap).length > 0) {
        setSessionTeacherPasswords((prev) => ({ ...prev, ...pwMap }));
      }
      setTeacherImportRows([]);
      setTeacherImportFileName('');
      setTeacherImportError('');
      setTeacherGeneratedCreds(generated);
      setCopiedTeacherCreds(false);
      onNotify(
        lang === 'ar'
          ? `تم استيراد ${res.created_count} معلم وإنشاء بيانات الدخول بنجاح! يمكنك تنزيل البطاقات PDF الآن.`
          : `Imported ${res.created_count} teacher(s) with school email logins! Download PDF cards below.`,
        'success',
      );
      await onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Could not import teachers.', 'error');
    } finally {
      setImportingTeachers(false);
    }
  };

  const handleDownloadGeneratedTeacherCardsPdf = async () => {
    if (teacherGeneratedCreds.length === 0) return;
    setGeneratingTeacherCardsPdf(true);
    try {
      const branding = getCardsBranding();
      const platformUrl =
        (cardsPdfPlatformUrl || (typeof window !== 'undefined' ? window.location.origin : '')).trim() ||
        'https://campfire.education';
      await generateStudentCardsPdf({
        cardRole: 'teacher',
        cards: teacherGeneratedCreds.map((c) => ({
          full_name: c.full_name,
          role: 'teacher',
          staff_title: c.staff_title,
          subjects_label: c.subject_names,
          username: c.email || c.username,
          password: c.password,
        })),
        platformUrl,
        schoolName: branding.schoolName,
        schoolLogoUrl: branding.schoolLogoUrl,
        schoolBackgroundUrl: branding.schoolBackgroundUrl,
        schoolThemePrimary: branding.schoolThemePrimary,
        schoolThemeSecondary: branding.schoolThemeSecondary,
        schoolThemeAccent: branding.schoolThemeAccent,
        lang,
        filename: `teacher-login-cards-${new Date().toISOString().slice(0, 10)}.pdf`,
      });
      onNotify(
        lang === 'ar'
          ? `تم إنشاء ملف PDF لبطاقات ${teacherGeneratedCreds.length} معلم.`
          : `Downloaded PDF login cards for ${teacherGeneratedCreds.length} teacher(s).`,
        'success',
      );
    } catch (err: any) {
      onNotify(err?.message || 'Could not generate teacher cards PDF.', 'error');
    } finally {
      setGeneratingTeacherCardsPdf(false);
    }
  };

  const downloadGeneratedTeacherCredentialsExcel = () => {
    if (teacherGeneratedCreds.length === 0) return;
    const rows = teacherGeneratedCreds.map((c) => ({
      'Full Name': c.full_name,
      Title: c.staff_title || '',
      Subjects: c.subject_names || '',
      'Email / Username': c.email || c.username,
      Password: c.password,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 24 }, { wch: 20 }, { wch: 24 }, { wch: 30 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Teacher Logins');
    XLSX.writeFile(wb, 'teacher-generated-logins.xlsx');
  };

  const getSchoolInitials = (schoolName?: string | null): string => {
    const cleaned = (schoolName || '')
      .trim()
      .toLowerCase()
      .replace(/['’]s\b/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (words.length === 0) return 'cf';
    if (words.length === 1) {
      return words[0].length <= 4 ? words[0] : words[0].slice(0, 3);
    }
    return words.map((w) => w[0]).join('').slice(0, 12) || 'cf';
  };

  const suggestUsernameFromName = (fullName: string, overrideSchoolName?: string | null): string => {
    const honorifics = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'prof', 'eng', 'ustadh', 'sir']);
    const rawParts = fullName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s.-]/g, '')
      .split(/[\s.]+/)
      .filter(Boolean);
    const parts =
      rawParts.length >= 2 && honorifics.has(rawParts[0]) ? rawParts.slice(1) : rawParts;
    const local =
      parts.length >= 2
        ? `${parts[0]}.${parts[parts.length - 1]}`
        : parts[0] || `student.${Math.floor(100 + Math.random() * 900)}`;
    const schoolRaw = overrideSchoolName || getCardsBranding().schoolName || 'Campfire';
    const initials = getSchoolInitials(schoolRaw);
    return `${local}@${initials}.com`;
  };

  const openCredentialsModal = (student: UserProfile) => {
    setCredStudent(student);
    setCredUsername(student.username || '');
    setCredPassword('');
    setCredShowPassword(false);
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credStudent) return;
    const isPending = Boolean(credStudent.credentials_pending || !credStudent.username);
    const cleanUsername = credUsername.trim().toLowerCase().replace(/[^a-z0-9_.@-]/g, '');
    if (cleanUsername.length < 3) {
      onNotify('Username must be at least 3 characters (letters, numbers, ., _, @ or -).', 'error');
      return;
    }
    if (isPending && credPassword.length < 6) {
      onNotify('Password must be at least 6 characters.', 'error');
      return;
    }
    if (!isPending && credPassword.length > 0 && credPassword.length < 6) {
      onNotify('New password must be at least 6 characters.', 'error');
      return;
    }
    setSavingCreds(true);
    try {
      await apiRequest(`/api/users/${credStudent.id}/credentials`, {
        method: 'POST',
        body: JSON.stringify({
          username: cleanUsername,
          password: credPassword,
        }),
      });
      if (credPassword.length > 0) {
        const targetId = credStudent.id;
        const savedPw = credPassword;
        setSessionStudentPasswords((prev) => ({ ...prev, [targetId]: savedPw }));
      }
      onNotify(
        isPending
          ? `Username & password saved for ${credStudent.full_name}.`
          : `Updated login credentials for ${credStudent.full_name}.`,
        'success',
      );
      setCredStudent(null);
      setCredUsername('');
      setCredPassword('');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not save student login credentials.', 'error');
    } finally {
      setSavingCreds(false);
    }
  };

  const effectiveClassroomRole: UserRole =
    newRole === 'teacher' && !isOwnerOrAdmin ? 'student' : newRole === 'admin' ? 'student' : newRole;

  const handleRegisterUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUser(true);
    try {
      const targetRole = effectiveClassroomRole;
      const isStaffRole = targetRole === 'teacher';
      const createdRes = await apiRequest<{ user?: UserProfile }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          role: targetRole,
          full_name: newName,
          username: targetRole === 'student' ? newUsername : undefined,
          email: targetRole !== 'student' ? newEmail : undefined,
          password: newPassword,
          school_id: newSchoolId || currentUser.school_id || null,
          class_id: targetRole === 'student' ? newClassId || null : null,
          year_group: targetRole === 'student' ? newYearGroup || null : undefined,
          gender: targetRole === 'student' ? newStudentGender || null : undefined,
          teacher_id: targetRole === 'student' && newStudentTeacherId ? newStudentTeacherId : undefined,
          staff_title: isStaffRole ? newStaffTitle : undefined,
          department_id: isStaffRole ? newDepartmentId || null : null,
          subject_ids: isStaffRole ? newTeacherSubjectIds : undefined,
          student_username: targetRole === 'parent' ? newParentChildUsername : undefined,
        }),
      });
      if (targetRole === 'student' && createdRes?.user?.id && newPassword) {
        const createdId = createdRes.user.id;
        const savedPw = newPassword;
        setSessionStudentPasswords((prev) => ({ ...prev, [createdId]: savedPw }));
      }
      onNotify(`${isStaffRole ? newStaffTitle : targetRole.toUpperCase()} account created!`, 'success');
      setNewName('');
      setNewUsername('');
      setNewEmail('');
      setNewPassword('');
      setNewYearGroup('');
      setNewStudentGender('');
      setNewStudentTeacherId('');
      setNewDepartmentId('');
      setNewTeacherSubjectIds([]);
      setNewParentChildUsername('');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingDept(true);
    try {
      await apiRequest('/api/departments', {
        method: 'POST',
        body: JSON.stringify({
          name: deptName,
          description: deptDesc,
          head_user_id: deptHeadId || null,
          staff_ids: deptStaffIds,
        }),
      });
      setDeptName('');
      setDeptDesc('');
      setDeptHeadId('');
      setDeptStaffIds([]);
      onNotify('Department created and leadership assigned!', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setCreatingDept(false);
    }
  };

  const handleUpdateDepartment = async (
    deptId: string,
    payload: { head_user_id?: string | null; staff_ids?: string[]; subject_ids?: string[] },
  ) => {
    try {
      await apiRequest(`/api/departments/${deptId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onNotify('Department leadership & staff updated.', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleUpdateSubjectLeadership = async (
    subjectId: string,
    payload: { head_user_id?: string | null; staff_ids?: string[] },
  ) => {
    try {
      await apiRequest(`/api/subjects/${subjectId}/leadership`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onNotify('Subject leadership & staff updated.', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleSetTeacherSubjects = async (staff: UserProfile, subjectIds: string[]) => {
    try {
      await apiRequest(`/api/users/${staff.id}/subjects`, {
        method: 'PATCH',
        body: JSON.stringify({ subject_ids: subjectIds }),
      });
      onNotify(`Updated subjects for ${staff.full_name}.`, 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleToggleTeacherSubject = async (teacher: UserProfile, subjectId: string) => {
    const currentIds = teacher.subject_ids || [];
    const nextIds = currentIds.includes(subjectId)
      ? currentIds.filter((id) => id !== subjectId)
      : [...currentIds, subjectId];
    await handleSetTeacherSubjects(teacher, nextIds);
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingSubject) return;
    setCreatingSubject(true);
    try {
      const res = await apiRequest<{ subject: Subject }>('/api/subjects', {
        method: 'POST',
        body: JSON.stringify({
          name: subName,
          icon: subIcon,
          description: subDesc,
        }),
      });
      setSubName('');
      setSubDesc('');
      if (res.subject?.id) setSelectedSubjectId(res.subject.id);
      onNotify('Subject added!', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setCreatingSubject(false);
    }
  };

  const handleCreateTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingTopic) return;
    if (!activeSubjectId) {
      onNotify('Select a subject first.', 'error');
      return;
    }
    setCreatingTopic(true);
    try {
      await apiRequest('/api/topics', {
        method: 'POST',
        body: JSON.stringify({
          subject_id: activeSubjectId,
          name: topicName,
          icon: topicIcon,
          stage_group: topicStage,
          description: topicDesc,
        }),
      });
      setTopicName('');
      setTopicDesc('');
      onNotify('Topic added to subject!', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setCreatingTopic(false);
    }
  };

  const handlePublishQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const allowedSet = new Set(editableSubjects.map((s) => s.id));
    const allowedTopics = topics.filter((t) => allowedSet.has(t.subject_id));
    const resolvedTopicId =
      allowedTopics.find((t) => t.id === qTopicId)?.id || allowedTopics[0]?.id || '';
    if (!resolvedTopicId) {
      onNotify('Please add a topic inside an assigned subject before publishing a question.', 'error');
      return;
    }
    if (!qFile && !qAudioFile && qAnswerMode === 'short') {
      onNotify('Please upload a question diagram/worksheet image or a listening audio file.', 'error');
      return;
    }

    let resolvedGroups = answerGroups;
    let resolvedMcqOptions: string[] | undefined;
    let resolvedMatchPairs: MatchPair[] | undefined;

    if (qAnswerMode === 'match') {
      const cleaned: MatchPair[] = [];
      const seenLeft = new Set<string>();
      for (const p of matchPairs) {
        const left = p.left.trim();
        const right = p.right.trim();
        if (!left && !right) continue;
        if (!left || !right) {
          onNotify('Every matching row must include both a left prompt and a right match.', 'error');
          return;
        }
        if (seenLeft.has(left.toLowerCase())) {
          onNotify(`Duplicate left prompt "${left}" is not allowed.`, 'error');
          return;
        }
        seenLeft.add(left.toLowerCase());
        cleaned.push({ left, right });
      }
      if (cleaned.length < 2) {
        onNotify('Match questions require at least 2 complete pairs.', 'error');
        return;
      }
      resolvedMatchPairs = cleaned;
      resolvedGroups = cleaned.map((p) => ({ values: [p.right] }));
    } else if (qAnswerMode === 'mcq') {
      const uniqueOpts = Array.from(new Set(mcqOptions.map((o) => o.trim()).filter(Boolean)));
      const selectedCorrect = (mcqOptions[mcqCorrectIdx] || '').trim();
      if (uniqueOpts.length < 2) {
        onNotify('Add at least 2 distinct multiple choice options.', 'error');
        return;
      }
      if (!selectedCorrect || !uniqueOpts.some((o) => o.toLowerCase() === selectedCorrect.toLowerCase())) {
        onNotify('Select a non-empty option as the correct answer.', 'error');
        return;
      }
      resolvedMcqOptions = uniqueOpts;
      resolvedGroups = [{ values: [selectedCorrect] }];
    } else if (qAnswerMode === 'explanation') {
      if (answerGroups.length === 0 && explanationModelText.trim()) {
        const p = explanationPartPrompt.trim();
        resolvedGroups = [{ values: [explanationModelText.trim()], ...(p ? { prompt: p } : {}) }];
      }
    } else if (qAnswerMode === 'short' && answerGroups.length === 0 && newGroupRaw.trim()) {
      const vals = newGroupRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (vals.length > 0) {
        const p = newGroupPrompt.trim();
        resolvedGroups = [{ values: vals, ...(p ? { prompt: p } : {}) }];
      }
    }

    if (resolvedGroups.length === 0) {
      onNotify(
        qAnswerMode === 'explanation'
          ? 'Enter the model explanation or expected meaning first.'
          : 'Add at least one accepted answer group.',
        'error',
      );
      return;
    }
    setPublishingQ(true);
    try {
      const uploadedImage = qFile ? await uploadFile(qFile) : null;
      const uploadedAudio = qAudioFile ? await uploadFile(qAudioFile) : null;
      const parsedStandards = Array.from(
        new Set(
          qStandardsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      );
      await apiRequest('/api/questions', {
        method: 'POST',
        body: JSON.stringify({
          topic_id: resolvedTopicId,
          title: qTitle,
          stage: qStage,
          target_year_group: qTargetYearGroup || null,
          image_url: uploadedImage?.url || '',
          audio_url: uploadedAudio?.url || null,
          audio_name: uploadedAudio?.originalName || null,
          points: qPoints,
          image_width_cm: qWidthCm ? Number(qWidthCm) : null,
          answer_mode: qAnswerMode,
          ...(resolvedMcqOptions ? { mcq_options: resolvedMcqOptions } : {}),
          ...(resolvedMatchPairs ? { match_pairs: resolvedMatchPairs } : {}),
          ...(parsedStandards.length > 0 ? { standards: parsedStandards } : {}),
          answer_groups: resolvedGroups,
        }),
      });
      setQTitle('');
      setQWidthCm('');
      setQTargetYearGroup('');
      setQFile(null);
      setQAudioFile(null);
      setExplanationPartPrompt('');
      setExplanationModelText('');
      setQStandardsRaw('');
      setMcqOptions(['', '', '', '']);
      setMcqCorrectIdx(0);
      setMatchPairs([
        { left: '', right: '' },
        { left: '', right: '' },
      ]);
      setNewGroupPrompt('');
      setNewGroupRaw('');
      setAnswerGroups([]);
      onNotify('Question published to the bank!', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message, 'error');
    } finally {
      setPublishingQ(false);
    }
  };

  const makeBatchItemFromFile = (file: File | null, indexOffset: number): BatchDraftItem => {
    const allowedSet = new Set(editableSubjects.map((s) => s.id));
    const allowedTopics = topics.filter((t) => allowedSet.has(t.subject_id));
    const defaultTopicId = allowedTopics.find((t) => t.id === qTopicId)?.id || allowedTopics[0]?.id || '';
    const baseName = file
      ? file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim()
      : `Question ${indexOffset + 1}`;
    return {
      localId: `b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      imageFile: file,
      previewUrl: file ? URL.createObjectURL(file) : null,
      audioFile: null,
      title: baseName || `Question ${indexOffset + 1}`,
      topicId: defaultTopicId,
      stage: qStage,
      targetYearGroup: qTargetYearGroup,
      points: qPoints || 10,
      widthCm: '',
      standardsRaw: qStandardsRaw,
      answerMode: 'short',
      shortSlots: [{ prompt: '', answers: '' }],
      mcqOptions: ['', '', '', ''],
      mcqCorrectIdx: 0,
      matchPairs: [
        { left: '', right: '' },
        { left: '', right: '' },
      ],
      explanationPrompt: '',
      explanationText: '',
    };
  };

  const handleBatchAddFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (incoming.length === 0) {
      onNotify('Select image files (PNG, JPG, WEBP, SVG) for batch questions.', 'error');
      return;
    }
    setBatchItems((prev) => {
      const remainingSlots = Math.max(0, 25 - prev.length);
      if (remainingSlots === 0) {
        onNotify('Maximum 25 pictures per batch. Publish this batch first!', 'info');
        return prev;
      }
      const sliced = incoming.slice(0, remainingSlots);
      if (sliced.length < incoming.length) {
        onNotify(`Added first ${sliced.length} pictures (limit 25 per batch).`, 'info');
      }
      const next = sliced.map((f, idx) => makeBatchItemFromFile(f, prev.length + idx));
      return [...prev, ...next];
    });
  };

  const removeBatchItem = (localId: string) => {
    setBatchItems((prev) => {
      const target = prev.find((x) => x.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((x) => x.localId !== localId);
    });
  };

  const clearBatchItems = () => {
    setBatchItems((prev) => {
      prev.forEach((x) => {
        if (x.previewUrl) URL.revokeObjectURL(x.previewUrl);
      });
      return [];
    });
  };

  const applyDefaultsToBatch = () => {
    const allowedSet = new Set(editableSubjects.map((s) => s.id));
    const allowedTopics = topics.filter((t) => allowedSet.has(t.subject_id));
    const defaultTopicId = allowedTopics.find((t) => t.id === qTopicId)?.id || allowedTopics[0]?.id || '';
    setBatchItems((prev) =>
      prev.map((item) => ({
        ...item,
        topicId: defaultTopicId || item.topicId,
        stage: qStage,
        targetYearGroup: qTargetYearGroup,
        points: qPoints || 10,
        ...(qStandardsRaw.trim() ? { standardsRaw: qStandardsRaw } : {}),
      })),
    );
    onNotify('Applied shared Topic, Stage, Year Group & Points defaults to all batch cards.', 'info');
  };

  const handlePublishBatch = async () => {
    if (publishingBatch) return;
    if (batchItems.length === 0) {
      onNotify('Select at least one picture or add a question card to publish.', 'error');
      return;
    }

    const allowedSet = new Set(editableSubjects.map((s) => s.id));
    const allowedTopics = topics.filter((t) => allowedSet.has(t.subject_id));
    const fallbackTopicId = allowedTopics.find((t) => t.id === qTopicId)?.id || allowedTopics[0]?.id || '';

    // Pre-validate every card before uploading files
    const preparedMeta: Array<{
      item: BatchDraftItem;
      resolvedTopicId: string;
      resolvedGroups: AnswerGroup[];
      resolvedMcq?: string[];
      resolvedMatchPairs?: MatchPair[];
      parsedStandards: string[];
    }> = [];

    for (let i = 0; i < batchItems.length; i++) {
      const item = batchItems[i];
      const numLabel = `Card #${i + 1}`;
      const resolvedTopicId = item.topicId || fallbackTopicId;
      if (!resolvedTopicId) {
        onNotify(`${numLabel}: Select a valid topic first.`, 'error');
        return;
      }
      if (!item.title.trim()) {
        onNotify(`${numLabel}: Enter a question title.`, 'error');
        return;
      }
      if (item.answerMode === 'short' && !item.imageFile && !item.audioFile) {
        onNotify(`${numLabel} ("${item.title}"): Attach a picture or listening audio.`, 'error');
        return;
      }

      let resolvedGroups: AnswerGroup[] = [];
      let resolvedMcq: string[] | undefined;
      let resolvedMatchPairs: MatchPair[] | undefined;

      if (item.answerMode === 'match') {
        const cleaned: MatchPair[] = [];
        const seenLeft = new Set<string>();
        for (const p of item.matchPairs) {
          const left = p.left.trim();
          const right = p.right.trim();
          if (!left && !right) continue;
          if (!left || !right) {
            onNotify(`${numLabel} ("${item.title}"): Fill both left and right in every matching pair.`, 'error');
            return;
          }
          if (seenLeft.has(left.toLowerCase())) {
            onNotify(`${numLabel} ("${item.title}"): Duplicate left prompt "${left}".`, 'error');
            return;
          }
          seenLeft.add(left.toLowerCase());
          cleaned.push({ left, right });
        }
        if (cleaned.length < 2) {
          onNotify(`${numLabel} ("${item.title}"): Match questions need at least 2 pairs.`, 'error');
          return;
        }
        resolvedMatchPairs = cleaned;
        resolvedGroups = cleaned.map((p) => ({ values: [p.right] }));
      } else if (item.answerMode === 'mcq') {
        const uniqueOpts = Array.from(new Set(item.mcqOptions.map((o) => o.trim()).filter(Boolean)));
        const selectedCorrect = (item.mcqOptions[item.mcqCorrectIdx] || '').trim();
        if (uniqueOpts.length < 2) {
          onNotify(`${numLabel} ("${item.title}"): MCQ needs at least 2 distinct options.`, 'error');
          return;
        }
        if (!selectedCorrect || !uniqueOpts.some((o) => o.toLowerCase() === selectedCorrect.toLowerCase())) {
          onNotify(`${numLabel} ("${item.title}"): Choose the correct MCQ option.`, 'error');
          return;
        }
        resolvedMcq = uniqueOpts;
        resolvedGroups = [{ values: [selectedCorrect] }];
      } else if (item.answerMode === 'explanation') {
        if (!item.explanationText.trim()) {
          onNotify(`${numLabel} ("${item.title}"): Enter the model explanation.`, 'error');
          return;
        }
        const expPrompt = item.explanationPrompt.trim();
        resolvedGroups = [
          {
            values: [item.explanationText.trim()],
            ...(expPrompt ? { prompt: expPrompt } : {}),
          },
        ];
      } else {
        const parsedSlots = item.shortSlots
          .map((slot) => {
            const values = slot.answers
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean);
            const prompt = slot.prompt.trim();
            return {
              values,
              ...(prompt ? { prompt } : {}),
            };
          })
          .filter((g) => g.values.length > 0);
        if (parsedSlots.length === 0) {
          onNotify(`${numLabel} ("${item.title}"): Fill in at least one answer slot under the picture.`, 'error');
          return;
        }
        resolvedGroups = parsedSlots;
      }

      const parsedStandards = Array.from(
        new Set(
          item.standardsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      );
      preparedMeta.push({
        item,
        resolvedTopicId,
        resolvedGroups,
        resolvedMcq,
        resolvedMatchPairs,
        parsedStandards,
      });
    }

    setPublishingBatch(true);
    try {
      // Upload all image files in ONE batch request
      const imageEntries = preparedMeta
        .map((m, idx) => ({ idx, file: m.item.imageFile }))
        .filter((e): e is { idx: number; file: File } => Boolean(e.file));

      const imageUrlsByIdx = new Map<number, string>();
      if (imageEntries.length > 0) {
        const uploaded = await uploadFilesBatch(imageEntries.map((e) => e.file));
        imageEntries.forEach((entry, uIdx) => {
          const fileMeta = uploaded.files[uIdx];
          if (fileMeta?.url) imageUrlsByIdx.set(entry.idx, fileMeta.url);
        });
      }

      // Upload any audio files sequentially (typically rare, at most a few)
      const audioByIdx = new Map<number, { url: string; originalName: string }>();
      for (let idx = 0; idx < preparedMeta.length; idx++) {
        const af = preparedMeta[idx].item.audioFile;
        if (af) {
          const up = await uploadFile(af);
          audioByIdx.set(idx, { url: up.url, originalName: up.originalName });
        }
      }

      const payloadQuestions = preparedMeta.map((m, idx) => {
        const aud = audioByIdx.get(idx);
        return {
          topic_id: m.resolvedTopicId,
          title: m.item.title.trim(),
          stage: m.item.stage,
          target_year_group: m.item.targetYearGroup || null,
          image_url: imageUrlsByIdx.get(idx) || '',
          audio_url: aud?.url || null,
          audio_name: aud?.originalName || null,
          points: m.item.points,
          image_width_cm: m.item.widthCm ? Number(m.item.widthCm) : null,
          answer_mode: m.item.answerMode,
          ...(m.resolvedMcq ? { mcq_options: m.resolvedMcq } : {}),
          ...(m.resolvedMatchPairs ? { match_pairs: m.resolvedMatchPairs } : {}),
          ...(m.parsedStandards.length > 0 ? { standards: m.parsedStandards } : {}),
          answer_groups: m.resolvedGroups,
        };
      });

      await apiRequest('/api/questions/batch', {
        method: 'POST',
        body: JSON.stringify({ questions: payloadQuestions }),
      });

      clearBatchItems();
      onNotify(`Published ${payloadQuestions.length} question(s) in batch!`, 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not publish batch questions.', 'error');
    } finally {
      setPublishingBatch(false);
    }
  };

  const openEditTopic = (t: Topic) => {
    setEditingTopicId(t.id);
    setEditTopicName(t.name);
    setEditTopicIcon(t.icon || '📌');
    setEditTopicStage(t.stage_group || '');
    setEditTopicDesc(t.description || '');
  };

  const handleSaveTopicEdit = async (topicId: string) => {
    if (!editTopicName.trim()) {
      onNotify('Topic name cannot be empty.', 'error');
      return;
    }
    setSavingTopicEdit(true);
    try {
      await apiRequest(`/api/topics/${topicId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editTopicName.trim(),
          icon: editTopicIcon.trim() || '📌',
          stage_group: editTopicStage.trim(),
          description: editTopicDesc.trim(),
        }),
      });
      setEditingTopicId(null);
      onNotify('Topic updated!', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not update topic.', 'error');
    } finally {
      setSavingTopicEdit(false);
    }
  };

  const openEditQuestionModal = (q: MathQuestion) => {
    setEditingQuestion(q);
    setEditQTitle(q.title || '');
    setEditQTopicId(q.topic_id || '');
    setEditQStage(q.stage || yearGroupOptions[0] || 'Year 5');
    setEditQYearGroup(q.target_year_group || '');
    setEditQPoints(q.points || 10);
    setEditQWidthCm(q.image_width_cm ? String(q.image_width_cm) : '');
    setEditQStandardsRaw((q.standards || []).join(', '));
    setEditQImageUrl(q.image_url || '');
    setEditQNewImageFile(null);
    setEditQAudioUrl(q.audio_url || null);
    setEditQAudioName(q.audio_name || null);
    setEditQNewAudioFile(null);

    const mode: 'short' | 'explanation' | 'mcq' | 'match' =
      q.answer_mode === 'explanation'
        ? 'explanation'
        : q.answer_mode === 'mcq'
          ? 'mcq'
          : q.answer_mode === 'match'
            ? 'match'
            : 'short';
    setEditQMode(mode);

    const groups = q.answer_groups || [];
    if (mode === 'mcq') {
      const opts = q.mcq_options && q.mcq_options.length >= 2 ? [...q.mcq_options] : ['', '', '', ''];
      const correctVal = (groups[0]?.values?.[0] || '').trim().toLowerCase();
      const foundIdx = opts.findIndex((o) => o.trim().toLowerCase() === correctVal);
      setEditQMcqOptions(opts);
      setEditQMcqCorrectIdx(foundIdx >= 0 ? foundIdx : 0);
      setEditQShortSlots([{ prompt: '', answers: '' }]);
      setEditQMatchPairs([{ left: '', right: '' }, { left: '', right: '' }]);
      setEditQExplanationPrompt('');
      setEditQExplanationText('');
    } else if (mode === 'match') {
      const pairs =
        q.match_pairs && q.match_pairs.length >= 2
          ? q.match_pairs.map((p) => ({ left: p.left, right: p.right }))
          : [{ left: '', right: '' }, { left: '', right: '' }];
      setEditQMatchPairs(pairs);
      setEditQShortSlots([{ prompt: '', answers: '' }]);
      setEditQMcqOptions(['', '', '', '']);
      setEditQMcqCorrectIdx(0);
      setEditQExplanationPrompt('');
      setEditQExplanationText('');
    } else if (mode === 'explanation') {
      setEditQExplanationPrompt(groups[0]?.prompt || '');
      setEditQExplanationText((groups[0]?.values || []).join(', '));
      setEditQShortSlots([{ prompt: '', answers: '' }]);
      setEditQMcqOptions(['', '', '', '']);
      setEditQMcqCorrectIdx(0);
      setEditQMatchPairs([{ left: '', right: '' }, { left: '', right: '' }]);
    } else {
      setEditQShortSlots(
        groups.length > 0
          ? groups.map((g) => ({
              prompt: g.prompt || '',
              answers: (g.values || []).join(', '),
            }))
          : [{ prompt: '', answers: '' }],
      );
      setEditQMcqOptions(['', '', '', '']);
      setEditQMcqCorrectIdx(0);
      setEditQMatchPairs([{ left: '', right: '' }, { left: '', right: '' }]);
      setEditQExplanationPrompt('');
      setEditQExplanationText('');
    }
  };

  const handleSaveQuestionEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQuestion || savingQuestionEdit) return;
    if (!editQTitle.trim()) {
      onNotify('Question title is required.', 'error');
      return;
    }
    if (!editQTopicId) {
      onNotify('Select a topic.', 'error');
      return;
    }

    let resolvedGroups: AnswerGroup[] = [];
    let resolvedMcqOptions: string[] | undefined;
    let resolvedMatchPairs: MatchPair[] | undefined;

    if (editQMode === 'match') {
      const cleaned: MatchPair[] = [];
      const seenLeft = new Set<string>();
      for (const p of editQMatchPairs) {
        const left = p.left.trim();
        const right = p.right.trim();
        if (!left && !right) continue;
        if (!left || !right) {
          onNotify('Every Match row needs both a left prompt and a right match.', 'error');
          return;
        }
        if (seenLeft.has(left.toLowerCase())) {
          onNotify(`Duplicate left item "${left}" in Match rows.`, 'error');
          return;
        }
        seenLeft.add(left.toLowerCase());
        cleaned.push({ left, right });
      }
      if (cleaned.length < 2) {
        onNotify('Match questions need at least 2 complete pairs.', 'error');
        return;
      }
      resolvedMatchPairs = cleaned;
      resolvedGroups = cleaned.map((p) => ({ values: [p.right] }));
    } else if (editQMode === 'mcq') {
      const cleanedOpts = Array.from(new Set(editQMcqOptions.map((o) => o.trim()).filter(Boolean)));
      const chosen = (editQMcqOptions[editQMcqCorrectIdx] || '').trim();
      if (cleanedOpts.length < 2) {
        onNotify('Multiple choice questions require at least 2 distinct options.', 'error');
        return;
      }
      if (!chosen || !cleanedOpts.some((o) => o.toLowerCase() === chosen.toLowerCase())) {
        onNotify('Select which multiple choice option is the correct answer.', 'error');
        return;
      }
      resolvedMcqOptions = cleanedOpts;
      resolvedGroups = [{ values: [chosen] }];
    } else if (editQMode === 'explanation') {
      const modelVal = editQExplanationText.trim();
      if (!modelVal) {
        onNotify('Enter the model answer / meaning for AI checking.', 'error');
        return;
      }
      const pText = editQExplanationPrompt.trim();
      resolvedGroups = [pText ? { values: [modelVal], prompt: pText } : { values: [modelVal] }];
    } else {
      const built: AnswerGroup[] = [];
      for (const s of editQShortSlots) {
        const vals = s.answers
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean);
        if (vals.length === 0) continue;
        const pText = s.prompt.trim();
        built.push(pText ? { values: vals, prompt: pText } : { values: vals });
      }
      if (built.length === 0) {
        onNotify('Add at least one answer slot with an accepted answer.', 'error');
        return;
      }
      if (!editQImageUrl && !editQNewImageFile && !editQAudioUrl && !editQNewAudioFile) {
        onNotify('Short-answer questions need an image or listening audio.', 'error');
        return;
      }
      resolvedGroups = built;
    }

    setSavingQuestionEdit(true);
    try {
      let nextImageUrl = editQImageUrl;
      if (editQNewImageFile) {
        const upImg = await uploadFile(editQNewImageFile);
        nextImageUrl = upImg.url;
      }
      let nextAudioUrl = editQAudioUrl;
      let nextAudioName = editQAudioName;
      if (editQNewAudioFile) {
        const upAud = await uploadFile(editQNewAudioFile);
        nextAudioUrl = upAud.url;
        nextAudioName = upAud.originalName;
      }
      const parsedStandards = Array.from(
        new Set(
          editQStandardsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      );
      await apiRequest(`/api/questions/${editingQuestion.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: editQTitle.trim(),
          topic_id: editQTopicId,
          stage: editQStage,
          target_year_group: editQYearGroup || null,
          points: Math.max(1, Number(editQPoints) || 10),
          image_width_cm: editQWidthCm ? Number(editQWidthCm) : null,
          image_url: nextImageUrl,
          audio_url: nextAudioUrl,
          audio_name: nextAudioName,
          standards: parsedStandards,
          answer_mode: editQMode,
          ...(resolvedMcqOptions ? { mcq_options: resolvedMcqOptions } : {}),
          ...(resolvedMatchPairs ? { match_pairs: resolvedMatchPairs } : {}),
          answer_groups: resolvedGroups,
        }),
      });
      setEditingQuestion(null);
      onNotify('Question and answers updated!', 'success');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not update question.', 'error');
    } finally {
      setSavingQuestionEdit(false);
    }
  };

  const openAssignEditor = (q: MathQuestion) => {
    if (expandedAssignQId === q.id) {
      setExpandedAssignQId(null);
      return;
    }
    const existing = questionAssignments.find(
      (a) => a.question_id === q.id && a.teacher_id === currentUser.id,
    );
    setDraftAssignScope(existing ? existing.scope : 'none');
    setDraftAssignClassId(existing?.class_id || classes[0]?.id || '');
    setDraftAssignYearGroup(existing?.year_group || yearGroupOptions[0] || '');
    setDraftAssignStudentIds(existing?.student_ids || []);
    setExpandedAssignQId(q.id);
  };

  const handleSaveQuestionAssignment = async (questionId: string) => {
    if (draftAssignScope === 'class' && !draftAssignClassId) {
      onNotify('Select a class for this question.', 'error');
      return;
    }
    if (draftAssignScope === 'year_group' && !draftAssignYearGroup) {
      onNotify('Select a Year Group for this question.', 'error');
      return;
    }
    if (draftAssignScope === 'selected' && draftAssignStudentIds.length === 0) {
      onNotify('Select at least one student or switch assignment scope.', 'error');
      return;
    }
    setSavingAssign(true);
    try {
      await apiRequest(`/api/questions/${questionId}/assign`, {
        method: 'PUT',
        body: JSON.stringify({
          scope: draftAssignScope,
          class_id: draftAssignScope === 'class' ? draftAssignClassId : null,
          year_group: draftAssignScope === 'year_group' ? draftAssignYearGroup : null,
          student_ids: draftAssignScope === 'selected' ? draftAssignStudentIds : [],
        }),
      });
      const assignedClassName = classes.find((c) => c.id === draftAssignClassId)?.name || 'Class';
      onNotify(
        draftAssignScope === 'none'
          ? 'Question set to Teachers Only.'
          : draftAssignScope === 'all'
            ? 'Question assigned to all accessible students.'
            : draftAssignScope === 'class'
              ? `Question assigned to class "${assignedClassName}".`
              : draftAssignScope === 'year_group'
                ? `Question assigned to Year Group "${draftAssignYearGroup}".`
                : `Question assigned to ${draftAssignStudentIds.length} selected student(s).`,
        'success',
      );
      setExpandedAssignQId(null);
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not save question assignment.', 'error');
    } finally {
      setSavingAssign(false);
    }
  };

  const toggleSelectQuestion = (questionId: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(questionId) ? prev.filter((id) => id !== questionId) : [...prev, questionId],
    );
  };

  const handleBulkAssignSubmit = async () => {
    if (selectedQuestionIds.length === 0) {
      onNotify('Select at least one question first.', 'error');
      return;
    }
    const targetClassId = bulkAssignClassId || classes[0]?.id || '';
    const targetYearGroup = bulkAssignYearGroup || yearGroupOptions[0] || '';
    if (bulkAssignScope === 'class' && !targetClassId) {
      onNotify('Select a class to assign the selected questions.', 'error');
      return;
    }
    if (bulkAssignScope === 'year_group' && !targetYearGroup) {
      onNotify('Select a Year Group to assign the selected questions.', 'error');
      return;
    }
    if (bulkAssignScope === 'selected' && bulkAssignStudentIds.length === 0) {
      onNotify('Select at least one student or switch assignment scope.', 'error');
      return;
    }

    setSavingBulkAssign(true);
    try {
      const res = await apiRequest<{ updated_count: number }>('/api/questions/bulk-assign', {
        method: 'PUT',
        body: JSON.stringify({
          question_ids: selectedQuestionIds,
          scope: bulkAssignScope,
          class_id: bulkAssignScope === 'class' ? targetClassId : null,
          year_group: bulkAssignScope === 'year_group' ? targetYearGroup : null,
          student_ids: bulkAssignScope === 'selected' ? bulkAssignStudentIds : [],
        }),
      });
      const assignedClassName = classes.find((c) => c.id === targetClassId)?.name || 'Class';
      onNotify(
        bulkAssignScope === 'none'
          ? `${res.updated_count} question(s) set to Teachers Only.`
          : bulkAssignScope === 'all'
            ? `${res.updated_count} question(s) assigned to all accessible students.`
            : bulkAssignScope === 'class'
              ? `${res.updated_count} question(s) assigned to class "${assignedClassName}".`
              : bulkAssignScope === 'year_group'
                ? `${res.updated_count} question(s) assigned to Year Group "${targetYearGroup}".`
                : `${res.updated_count} question(s) assigned to ${bulkAssignStudentIds.length} student(s).`,
        'success',
      );
      setBulkAssignOpen(false);
      setSelectedQuestionIds([]);
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not bulk-assign selected questions.', 'error');
    } finally {
      setSavingBulkAssign(false);
    }
  };

  const openShareToTeachersModal = (questionIds: string[]) => {
    if (questionIds.length === 0) return;
    setShareModalQIds(questionIds);
    setShareTargetTeacherIds([]);
    setShareTeacherSearch('');
    setShareTeacherSchoolFilter('all');
    setShareNote('');
  };

  const handleSendQuestionsToTeachers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (shareModalQIds.length === 0 || shareTargetTeacherIds.length === 0) {
      onNotify('Select at least one teacher to receive the selected question(s).', 'error');
      return;
    }
    setSendingShare(true);
    try {
      const res = await apiRequest<{ added_count: number; question_count: number; teacher_count: number }>(
        '/api/owner/questions/share',
        {
          method: 'POST',
          body: JSON.stringify({
            question_ids: shareModalQIds,
            teacher_ids: shareTargetTeacherIds,
            note: shareNote.trim() || undefined,
          }),
        },
      );
      onNotify(
        `Sent ${res.question_count} question(s) to ${res.teacher_count} teacher(s) (${res.added_count} new share${res.added_count === 1 ? '' : 's'}).`,
        'success',
      );
      setShareModalQIds([]);
      setShareTargetTeacherIds([]);
      setSelectedQuestionIds([]);
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not send questions to teachers.', 'error');
    } finally {
      setSendingShare(false);
    }
  };

  const handleRevokeTeacherShare = async (questionId: string, teacherId: string) => {
    const key = `${questionId}:${teacherId}`;
    setRevokingShareKey(key);
    try {
      await apiRequest('/api/owner/questions/share', {
        method: 'DELETE',
        body: JSON.stringify({ question_id: questionId, teacher_id: teacherId }),
      });
      onNotify('Removed teacher share access.', 'info');
      await onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Could not remove teacher share.', 'error');
    } finally {
      setRevokingShareKey(null);
    }
  };

  if (tab === 'schools') {
    const pendingSchoolRequests = schoolRequests.filter((r) => r.status === 'pending');
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {lang === 'ar' ? 'إدارة المدارس والمراقبة' : 'School Management & Oversight'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {lang === 'ar'
              ? 'أضف المدارس أو راجع طلبات إنشائها، وشغّل المدرسة التجريبية المعزولة، وتابع نشاط الإضافة عبر المنصة.'
              : 'Add or approve schools, launch an isolated demo school with all 9 subjects, and track who adds schools and teachers.'}
          </p>
        </div>

        {canAdd && (
          <CollapsibleSection
            title={
              isOwner
                ? lang === 'ar'
                  ? 'إضافة مدرسة جديدة'
                  : 'Add New School'
                : lang === 'ar'
                  ? 'طلب موافقة إنشاء مدرسة'
                  : 'Request New School'
            }
            subtitle={
              !isOwner
                ? lang === 'ar'
                  ? 'تُرسل الطلبات لمالك المنصة للموافقة قبل إنشاء المدرسة.'
                  : 'Requests are sent to the Platform Owner for approval before creation.'
                : lang === 'ar'
                  ? 'أضف مدرسة جديدة وحدد الإدارة أو الفرع.'
                  : 'Register a new school and optional district or campus.'
            }
            icon={<Building2 className="h-4 w-4" />}
            tone="teal"
            compact
            defaultOpen={false}
          >
            <form onSubmit={handleCreateSchool} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <input
                type="text"
                dir="auto"
                required
                placeholder={lang === 'ar' ? 'اسم المدرسة' : 'School Name'}
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-5"
              />
              <input
                type="text"
                dir="auto"
                placeholder={lang === 'ar' ? 'الإدارة / الفرع (اختياري)' : 'District / Campus (optional)'}
                value={schoolDistrict}
                onChange={(e) => setSchoolDistrict(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-4"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 sm:col-span-3 cursor-pointer"
              >
                <Building2 className="h-4 w-4 shrink-0" />
                {isOwner
                  ? lang === 'ar' ? 'إضافة مدرسة' : 'Add School'
                  : lang === 'ar' ? 'طلب موافقة إنشاء مدرسة' : 'Request School Approval'}
              </button>
              <div className="sm:col-span-12 rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                <p className="text-xs font-bold text-slate-700">
                  {lang === 'ar'
                    ? 'نظام المدرسة والمراحل الدراسية (IG / Year 1–12 / American / National)'
                    : 'School System & Year Groups (IG / Year 1–12 / American / National)'}
                </p>
                {renderCurriculumSelector({
                  system: schoolSystem,
                  setSystem: setSchoolSystem,
                  americanStyle: schoolAmericanStyle,
                  setAmericanStyle: setSchoolAmericanStyle,
                  nationalSecStyle: schoolNationalSecStyle,
                  setNationalSecStyle: setSchoolNationalSecStyle,
                  presetId: createSchoolPresetId,
                })}
              </div>
              {!isOwner && (
                <p className="sm:col-span-12 text-xs font-medium text-amber-700 break-words">
                  {lang === 'ar'
                    ? 'لأمان المنصة: يُرسل طلب إنشاء أي مدرسة جديدة إلى مالك المنصة أولاً ولا تُنشأ المدرسة إلا بعد موافقته.'
                    : 'Security gate: new schools are sent to the Platform Owner for approval and are not created until approved.'}
                </p>
              )}
            </form>
          </CollapsibleSection>
        )}

        {/* Owner Isolated Demo School Generator (9 Subjects, Zero Live Impact) */}
        {isOwner && !readOnly && (
          <CollapsibleSection
            title={
              lang === 'ar'
                ? 'المدرسة التجريبية الشاملة (Campfire Demo Academy)'
                : 'Isolated Demo School (Campfire Demo Academy)'
            }
            meta={
              demoSchoolPresent
                ? lang === 'ar'
                  ? 'مُنشأة وجاهزة'
                  : 'Active & Isolated'
                : lang === 'ar'
                  ? 'غير مُنشأة'
                  : 'Not Generated'
            }
            subtitle={
              lang === 'ar'
                ? 'مدرسة تجريبية واقعية ومعزولة بالكامل بجميع المواد التسع دون المساس ببياناتك الحقيقية.'
                : 'Full isolated sandbox with Principal, Admins, 8 Teachers, 12 Students, 6 Parents & all 9 subjects.'
            }
            icon={<Sparkles className="h-4 w-4" />}
            tone="indigo"
            compact
            defaultOpen={false}
          >
            <div className="space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed break-words">
                {lang === 'ar'
                  ? 'مدرسة تجريبية واقعية ومعزولة بالكامل تضم مدير مدرسة، مسؤوليْن إدارييْن، 8 معلمين ورؤساء أقسام، 12 طالباً في 4 فصول (5A/5B/7A/7B)، 6 أولياء أمور، 9 مواد، 36 سؤالاً، 4 اختبارات، حضور 5 أيام، تحليل معايير، جداول، خطط أسبوعية ومهام — دون المساس بأي بيانات حقيقية.'
                  : 'Realistic, fully isolated test school with 1 Principal, 2 School Admins, 8 Teachers & Dept Heads, 12 Students across 4 classes (5A/5B/7A/7B), 6 Parents, all 9 subjects, 36 questions, 4 quizzes, 5-day attendance, standards analysis, timetables, weekly plans & tasks — without touching live data.'}
              </p>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={generatingDemo || removingDemo}
                  onClick={() => void handleGenerateDemoSchool()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${generatingDemo ? 'animate-spin' : ''}`} />
                  {generatingDemo
                    ? lang === 'ar' ? 'جارٍ التجهيز…' : 'Generating…'
                    : demoSchoolPresent
                      ? lang === 'ar' ? 'إعادة ضبط التجريبية' : 'Reset Demo School'
                      : lang === 'ar' ? 'إنشاء مدرسة تجريبية (9 مواد)' : 'Generate Demo School'}
                </button>
                {demoSchoolPresent && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowDemoCreds((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {lang === 'ar'
                        ? showDemoCreds ? 'إخفاء الحسابات' : 'حسابات التجربة'
                        : showDemoCreds ? 'Hide Logins' : 'Demo Logins'}
                    </button>
                    <button
                      type="button"
                      disabled={removingDemo || generatingDemo}
                      onClick={() => void handleRemoveDemoSchool()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {removingDemo
                        ? lang === 'ar' ? 'جارٍ الحذف…' : 'Removing…'
                        : lang === 'ar' ? 'حذف التجريبية فقط' : 'Remove Demo'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {demoSchoolPresent && showDemoCreds && demoCredentials && (
              <div className="mt-4 rounded-xl border border-indigo-200 bg-white p-4 text-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <p className="font-bold text-indigo-950">
                    {lang === 'ar' ? 'بيانات الدخول للمدرسة التجريبية (انقر لنسخ أي حساب)' : 'Demo Academy Login Accounts (click any account to copy)'}
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(demoCredentials.password);
                        onNotify(lang === 'ar' ? 'تم نسخ كلمة المرور.' : 'Demo password copied.', 'success');
                      } catch {
                        onNotify('Could not copy password.', 'error');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md bg-indigo-50 border border-indigo-200 px-2.5 py-1 font-mono font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                  >
                    <span dir="ltr">
                      {lang === 'ar' ? 'كلمة المرور للجميع:' : 'Shared Password:'} {demoCredentials.password}
                    </span>
                    <Copy className="h-3 w-3 shrink-0" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {/* Principal & School Admins */}
                  <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-3 space-y-2.5 min-w-0">
                    <div>
                      <p className="font-bold text-teal-900 mb-1">
                        {lang === 'ar' ? 'مدير المدرسة (Principal)' : 'School Principal'}
                      </p>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(demoCredentials.principal.identifier);
                            onNotify(lang === 'ar' ? 'تم نسخ حساب المدير.' : 'Copied Principal login.', 'success');
                          } catch {}
                        }}
                        className="w-full text-start rounded-md border border-teal-200 bg-white px-2.5 py-1.5 hover:bg-teal-50 cursor-pointer"
                      >
                        <p className="font-bold text-slate-900">{demoCredentials.principal.full_name} · <span className="font-medium text-teal-700">{demoCredentials.principal.title}</span></p>
                        <p dir="ltr" className="font-mono text-[11px] text-teal-800 break-all">{demoCredentials.principal.identifier}</p>
                      </button>
                    </div>

                    <div>
                      <p className="font-bold text-slate-800 mb-1">
                        {lang === 'ar' ? `مسؤولو الإدارة (${demoCredentials.admins.length})` : `School Admins (${demoCredentials.admins.length})`}
                      </p>
                      <div className="space-y-1.5">
                        {demoCredentials.admins.map((a) => (
                          <button
                            key={a.identifier}
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(a.identifier);
                                onNotify(lang === 'ar' ? `تم نسخ حساب ${a.full_name}` : `Copied ${a.full_name} login.`, 'success');
                              } catch {}
                            }}
                            className="w-full text-start rounded-md border border-slate-200 bg-white px-2.5 py-1.5 hover:bg-slate-50 cursor-pointer"
                          >
                            <p className="font-semibold text-slate-900">{a.full_name} · <span className="font-normal text-slate-500">{a.title}</span></p>
                            <p dir="ltr" className="font-mono text-[11px] text-slate-700 break-all">{a.identifier}</p>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Teachers */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 min-w-0">
                    <p className="font-bold text-slate-800 mb-1.5">
                      {lang === 'ar' ? `المعلمون ورؤساء الأقسام (${demoCredentials.teachers.length})` : `Teachers & Dept Heads (${demoCredentials.teachers.length})`}
                    </p>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pe-1">
                      {demoCredentials.teachers.map((tc) => (
                        <button
                          key={tc.identifier}
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(tc.identifier);
                              onNotify(lang === 'ar' ? `تم نسخ حساب ${tc.full_name}` : `Copied ${tc.full_name} login.`, 'success');
                            } catch {}
                          }}
                          className="w-full text-start rounded-md border border-slate-200 bg-white px-2.5 py-1.5 hover:bg-slate-50 cursor-pointer"
                        >
                          <p className="font-semibold text-slate-900">{tc.full_name} · <span className="font-normal text-indigo-700">{tc.title}</span></p>
                          <p dir="ltr" className="font-mono text-[11px] text-slate-700 break-all">{tc.identifier}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Students */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 min-w-0">
                    <p className="font-bold text-slate-800 mb-1.5">
                      {lang === 'ar' ? `الطلاب (${demoCredentials.students.length} طالباً في 4 فصول)` : `Students (${demoCredentials.students.length} across 4 classes)`}
                    </p>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pe-1">
                      {demoCredentials.students.map((st) => (
                        <button
                          key={st.identifier}
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(st.identifier);
                              onNotify(lang === 'ar' ? `تم نسخ حساب ${st.full_name}` : `Copied ${st.full_name} login.`, 'success');
                            } catch {}
                          }}
                          className="w-full text-start rounded-md border border-slate-200 bg-white px-2.5 py-1.5 hover:bg-slate-50 cursor-pointer"
                        >
                          <p className="font-semibold text-slate-900">{st.full_name} · <span className="font-normal text-slate-500">{st.class_name || st.title}</span></p>
                          <p dir="ltr" className="font-mono text-[11px] text-slate-700 break-all">{st.identifier}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Parents */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 min-w-0">
                    <p className="font-bold text-slate-800 mb-1.5">
                      {lang === 'ar' ? `أولياء الأمور (${demoCredentials.parents.length})` : `Parents (${demoCredentials.parents.length})`}
                    </p>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pe-1">
                      {demoCredentials.parents.map((pr) => (
                        <button
                          key={pr.identifier}
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(pr.identifier);
                              onNotify(lang === 'ar' ? `تم نسخ حساب ${pr.full_name}` : `Copied ${pr.full_name} login.`, 'success');
                            } catch {}
                          }}
                          className="w-full text-start rounded-md border border-slate-200 bg-white px-2.5 py-1.5 hover:bg-slate-50 cursor-pointer"
                        >
                          <p className="font-semibold text-slate-900">{pr.full_name} · <span className="font-normal text-slate-500">{pr.title}</span></p>
                          <p dir="ltr" className="font-mono text-[11px] text-slate-700 break-all">{pr.identifier}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </CollapsibleSection>
        )}

        {/* School Creation Approval Requests (Owner Approval Gate) */}
        {(pendingSchoolRequests.length > 0 || (!isOwner && schoolRequests.length > 0)) && (
          <CollapsibleSection
            title={
              isOwner
                ? lang === 'ar'
                  ? 'طلبات إنشاء المدارس بانتظار موافقتك'
                  : 'Pending School Approval Requests'
                : lang === 'ar'
                  ? 'حالة طلبات المدارس المقدمة منك'
                  : 'Your School Creation Requests'
            }
            meta={String((isOwner ? pendingSchoolRequests : schoolRequests).length)}
            icon={<Clock className="h-4 w-4" />}
            tone="amber"
            compact
            defaultOpen
          >
            <div className="space-y-2.5">
              {(isOwner ? pendingSchoolRequests : schoolRequests).map((req) => (
                <div
                  key={req.id}
                  className="rounded-xl border border-amber-200 bg-white p-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between min-w-0"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 break-words">{req.name}</span>
                      {req.district && (
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {req.district}
                        </span>
                      )}
                      {isValidYearGroupPresetId(req.year_group_preset) && (
                        <span className="rounded-md bg-teal-50 border border-teal-200 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
                          {lang === 'ar'
                            ? YEAR_GROUP_PRESETS[req.year_group_preset].shortAr
                            : YEAR_GROUP_PRESETS[req.year_group_preset].shortEn}
                        </span>
                      )}
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          req.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : req.status === 'rejected'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {req.status === 'approved'
                          ? lang === 'ar' ? 'مقبول' : 'Approved'
                          : req.status === 'rejected'
                            ? lang === 'ar' ? 'مرفوض' : 'Rejected'
                            : lang === 'ar' ? 'بانتظار الموافقة' : 'Pending'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 break-words">
                      {lang === 'ar'
                        ? `طلب بواسطة: ${req.requested_by_name} (${req.requested_by_role})${req.requested_by_email ? ` · ${req.requested_by_email}` : ''}`
                        : `Requested by ${req.requested_by_name} (${req.requested_by_role})${req.requested_by_email ? ` · ${req.requested_by_email}` : ''}`}
                    </p>
                    {req.notes && <p className="text-[11px] text-slate-500 break-words">{req.notes}</p>}
                    {req.rejection_reason && (
                      <p className="text-[11px] font-semibold text-rose-600 break-words">
                        {lang === 'ar' ? `سبب الرفض: ${req.rejection_reason}` : `Reason: ${req.rejection_reason}`}
                      </p>
                    )}
                  </div>
                  {isOwner && !readOnly && req.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <input
                        type="text"
                        dir="auto"
                        placeholder={lang === 'ar' ? 'سبب الرفض (اختياري)' : 'Reject note (optional)'}
                        value={rejectReasons[req.id] || ''}
                        onChange={(e) =>
                          setRejectReasons((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs w-40"
                      />
                      <button
                        type="button"
                        disabled={reviewingRequestId === req.id}
                        onClick={() => void handleApproveSchoolRequest(req.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {lang === 'ar' ? 'موافقة وإنشاء' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        disabled={reviewingRequestId === req.id}
                        onClick={() => void handleRejectSchoolRequest(req.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        {lang === 'ar' ? 'رفض' : 'Reject'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </CollapsibleSection>
        )}

        {/* Owner Platform-Wide User Login Credentials Manager */}
        {isOwner && !readOnly && (
          <OwnerCredentialsManager
            schools={schools}
            onRefresh={onRefresh}
            onNotify={onNotify}
          />
        )}

        {/* Owner Activity & Addition Audit Feed */}
        {isOwner && !readOnly && ownerAuditAlerts.length > 0 && (
          <CollapsibleSection
            title={
              lang === 'ar'
                ? 'سجل رقابة المالك (من أضاف مدرسة أو معلماً)'
                : 'Owner Security & Addition Audit Log'
            }
            meta={String(ownerAuditAlerts.slice(0, 12).length)}
            icon={<ShieldCheck className="h-4 w-4" />}
            tone="teal"
            compact
            defaultOpen={false}
          >
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
              {ownerAuditAlerts.slice(0, 12).map((al) => (
                <div key={al.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
                  <div className="flex-1 min-w-[min(100%,200px)]">
                    <p className="font-semibold text-slate-800 break-words">{al.summary}</p>
                    <p className="text-[11px] text-slate-500 break-words">
                      {lang === 'ar' ? 'بواسطة:' : 'Actor:'} {al.actor_name} ({al.actor_role})
                      {al.school_name ? ` · ${al.school_name}` : ''}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                    {new Date(al.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </CollapsibleSection>
        )}

        <CollapsibleSection
          title={lang === 'ar' ? 'المدارس المسجلة' : 'Registered Schools'}
          meta={String(schools.length)}
          icon={<Building2 className="h-4 w-4" />}
          defaultOpen
          bodyClassName="min-w-0 overflow-hidden"
        >
          <p className="mb-2 text-[11px] font-medium text-slate-400 md:hidden">
            {lang === 'ar'
              ? 'اسحب الجدول أفقياً لعرض جميع الأعمدة ←'
              : 'Swipe table horizontally to view all columns →'}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'الشعار (PNG)' : 'Logo (PNG)'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'اسم المدرسة والمُنشئ' : 'School Name'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'الإدارة / الفرع' : 'District'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'الثيم والخلفية' : 'App Theme & BG'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'الرابط و QR' : 'App Link & QR'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'الإدارة والمعلمون' : 'Admins & Teachers'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'الطلاب' : 'Students'}</th>
                  {!readOnly && <th className="px-3 py-2.5 text-end whitespace-nowrap">{lang === 'ar' ? 'إجراءات' : 'Actions'}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schools.map((s) => {
                  const sTheme = resolveSchoolTheme(s);
                  const sBg = resolveSafeUploadImageUrl(s.background_url);
                  return (
                  <tr key={s.id}>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        {s.logo_url ? (
                          <img
                            src={s.logo_url}
                            alt={`${s.name} logo`}
                            referrerPolicy="no-referrer"
                            className="h-9 w-9 rounded-lg border border-slate-200 bg-white object-contain p-0.5 shrink-0"
                          />
                        ) : (
                          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400 shrink-0">
                            <Building2 className="h-4 w-4" />
                          </div>
                        )}
                        {!readOnly && (
                          <div className="flex items-center gap-2 shrink-0">
                            <label className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                              <Upload className="h-3 w-3 text-teal-600" />
                              {uploadingLogoSchoolId === s.id ? 'Uploading…' : s.logo_url ? 'Change PNG' : 'Upload PNG'}
                              <input
                                type="file"
                                accept="image/png,.png"
                                className="hidden"
                                disabled={uploadingLogoSchoolId === s.id}
                                onChange={(e) => {
                                  const file = e.target.files?.[0] || null;
                                  e.target.value = '';
                                  void handleUploadSchoolLogo(s.id, file);
                                }}
                              />
                            </label>
                            {s.logo_url && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiRequest(`/api/schools/${s.id}/logo`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ logo_url: null }),
                                  });
                                  onNotify('School logo removed.', 'info');
                                  await onRefresh();
                                }}
                                className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-bold text-slate-900 min-w-[200px] max-w-[260px]">
                      {onEnterSchool && !readOnly ? (
                        <button
                          type="button"
                          onClick={() => onEnterSchool(s)}
                          className="group inline-flex max-w-full items-center gap-2 text-start font-bold text-teal-800 hover:text-teal-600 hover:underline cursor-pointer"
                          title={lang === 'ar' ? `فتح نظام ${s.name}` : `Open ${s.name} as a separate school system`}
                        >
                          <span className="truncate">{s.name}</span>
                          {activeOwnerSchool?.id === s.id && (
                            <span className="rounded-md bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold text-teal-800 shrink-0">
                              {lang === 'ar' ? 'نشط' : 'Active'}
                            </span>
                          )}
                        </button>
                      ) : (
                        <span className="block truncate" title={s.name}>{s.name}</span>
                      )}
                      {(s.created_by_name || s.approved_by_name || s.is_demo || isValidYearGroupPresetId(s.year_group_preset)) && (
                        <p className="mt-0.5 text-[11px] font-medium text-slate-500 break-words">
                          {s.created_by_name
                            ? lang === 'ar'
                              ? `أضافتها: ${s.created_by_name}`
                              : `Added by: ${s.created_by_name}`
                            : null}
                          {s.created_by_name && s.approved_by_name ? ' · ' : ''}
                          {s.approved_by_name
                            ? lang === 'ar'
                              ? `اعتماد: ${s.approved_by_name}`
                              : `Approved by: ${s.approved_by_name}`
                            : null}
                          {s.is_demo ? (lang === 'ar' ? ' · تجريبية معزولة' : ' · Demo') : ''}
                          {isValidYearGroupPresetId(s.year_group_preset)
                            ? ` · ${
                                lang === 'ar'
                                  ? YEAR_GROUP_PRESETS[s.year_group_preset].shortAr
                                  : YEAR_GROUP_PRESETS[s.year_group_preset].shortEn
                              }`
                            : ''}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-500 max-w-[160px] truncate" title={s.district || undefined}>
                      {s.district || '—'}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {sBg ? (
                          <img
                            src={sBg}
                            alt={`${s.name} background`}
                            referrerPolicy="no-referrer"
                            className="h-7 w-10 rounded-md border border-slate-200 object-cover shrink-0"
                          />
                        ) : (
                          <div className="flex h-7 w-10 items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 text-slate-400 shrink-0">
                            <ImageIcon className="h-3.5 w-3.5" />
                          </div>
                        )}
                        <div className="flex items-center gap-0.5" title="School theme palette">
                          <span
                            className="h-4 w-4 rounded-s border border-white shadow-xs"
                            style={{ backgroundColor: sTheme.primary }}
                          />
                          <span
                            className="h-4 w-4 border border-white shadow-xs"
                            style={{ backgroundColor: sTheme.secondary }}
                          />
                          <span
                            className="h-4 w-4 rounded-e border border-white shadow-xs"
                            style={{ backgroundColor: sTheme.accent }}
                          />
                        </div>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => openSchoolAppearanceModal(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Palette className="h-3 w-3 text-teal-600" />
                            {lang === 'ar' ? 'تخصيص' : 'Customize'}
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPortalQrSchool(s)}
                          className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-900 hover:bg-teal-100 cursor-pointer"
                          title={`Open dedicated app link and QR code for ${s.name}`}
                        >
                          <QrCode className="h-3.5 w-3.5 text-teal-700" />
                          {lang === 'ar' ? 'الرابط و QR' : 'App Link & QR'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(getSchoolPortalUrl(s.id));
                              onNotify(
                                lang === 'ar'
                                  ? `تم نسخ رابط تطبيق ${s.name}`
                                  : `Copied dedicated app link for ${s.name}`,
                                'success',
                              );
                            } catch {
                              onNotify('Could not copy link.', 'error');
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          title={getSchoolPortalUrl(s.id)}
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  {/* Admins & Teachers column follows */}
                    <td className="px-3 py-3 font-mono-num whitespace-nowrap">
                      {users.filter((u) => u.school_id === s.id && (u.role === 'teacher' || u.role === 'admin')).length}
                    </td>
                    <td className="px-3 py-3 font-mono-num whitespace-nowrap">
                      {users.filter((u) => u.school_id === s.id && u.role === 'student').length}
                    </td>
                    {!readOnly && (
                      <td className="px-3 py-3 text-end space-x-3 whitespace-nowrap">
                        {onEnterSchool && (
                          <button
                            type="button"
                            onClick={() => onEnterSchool(s)}
                            className="rounded-lg bg-teal-50 border border-teal-200 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                          >
                            {activeOwnerSchool?.id === s.id
                              ? lang === 'ar' ? 'تصفح النظام' : 'Viewing System'
                              : lang === 'ar' ? 'فتح النظام →' : 'Open System →'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/schools/${s.id}`, { method: 'DELETE' });
                            onNotify(lang === 'ar' ? 'تم حذف المدرسة.' : 'School removed.', 'info');
                            await onRefresh();
                          }}
                          className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'حذف' : 'Delete'}
                        </button>
                      </td>
                    )}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CollapsibleSection>
        <SchoolPortalModal
          school={portalQrSchool}
          onClose={() => setPortalQrSchool(null)}
          onNotify={onNotify}
        />

        {appearanceSchool && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
          >
            <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-extrabold text-slate-900 font-['Outfit'] break-words">
                    {lang === 'ar'
                      ? `تخصيص تطبيق المدرسة: ${appearanceSchool.name}`
                      : `Customize School App: ${appearanceSchool.name}`}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600 break-words">
                    {lang === 'ar'
                      ? 'ارفع صورة خلفية لتطبيق المدرسة واختر ألوان الثيم الخاصة بها — وتظهر تلقائياً في بوابة المدرسة والشهادات.'
                      : 'Upload a custom app background image and pick school theme colors — applied across the school portal, workspace, and certificates.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAppearanceSchool(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Live Preview Card */}
              <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900 h-44">
                {appearanceBgUrl ? (
                  <img
                    src={appearanceBgUrl}
                    alt={`${appearanceSchool.name} background preview`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img
                    src="/src/assets/images/hero_math_classroom_1796152402694.jpg"
                    alt="Default school preview"
                    className="h-full w-full object-cover opacity-80"
                  />
                )}
                <div
                  className="absolute inset-0"
                  style={{
                    background: `linear-gradient(135deg, ${appearancePrimary}E0 0%, ${appearanceSecondary}B8 100%)`,
                  }}
                />
                <div
                  className="absolute inset-x-0 bottom-0 h-1.5"
                  style={{ backgroundColor: appearanceAccent }}
                />
                <div className="relative z-10 flex h-full flex-col justify-between p-5 text-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-md bg-white/15 px-2.5 py-1 text-[11px] font-bold backdrop-blur-xs">
                      {lang === 'ar' ? 'معاينة تطبيق المدرسة والشهادة' : 'School App & Certificate Preview'}
                    </span>
                    <span
                      className="rounded-md px-2 py-0.5 text-[11px] font-bold text-slate-950"
                      style={{ backgroundColor: appearanceAccent }}
                    >
                      #1 · First Place
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    {appearanceSchool.logo_url ? (
                      <img
                        src={appearanceSchool.logo_url}
                        alt={`${appearanceSchool.name} logo`}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 rounded-xl border border-white/40 bg-white object-contain p-1 shrink-0"
                      />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/30 bg-white/15 shrink-0">
                        <Building2 className="h-6 w-6 text-white" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-lg font-extrabold truncate">{appearanceSchool.name}</p>
                      <p className="text-xs text-white/85 truncate">
                        {appearanceSchool.district || (lang === 'ar' ? 'تطبيق المدرسة الرسمي' : 'Dedicated School Portal App')}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Background Image Upload */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex-1 min-w-[min(100%,220px)]">
                    <p className="text-sm font-bold text-slate-900 break-words">
                      {lang === 'ar' ? 'صورة خلفية تطبيق المدرسة' : 'School App Background Image'}
                    </p>
                    <p className="text-xs text-slate-600 break-words">
                      {lang === 'ar'
                        ? 'تظهر في صفحة تسجيل الدخول المخصصة وخلفية التطبيق وفي شهادات الطلاب (PNG / JPG / WEBP).'
                        : 'Shown on the school portal screen, workspace backdrop, and printed student certificates (PNG / JPG / WEBP).'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingBgImage
                        ? lang === 'ar'
                          ? 'جاري الرفع…'
                          : 'Uploading…'
                        : appearanceBgUrl
                          ? lang === 'ar'
                            ? 'تغيير الخلفية'
                            : 'Change Background'
                          : lang === 'ar'
                            ? 'رفع صورة خلفية'
                            : 'Upload Background'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                        className="hidden"
                        disabled={uploadingBgImage}
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          e.target.value = '';
                          void handleUploadSchoolBackground(file);
                        }}
                      />
                    </label>
                    {appearanceBgUrl && (
                      <button
                        type="button"
                        onClick={() => setAppearanceBgUrl(null)}
                        className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        {lang === 'ar' ? 'إزالة الخلفية' : 'Remove'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Theme Presets & Color Pickers */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900">
                    {lang === 'ar' ? 'ألوان ثيم تطبيق المدرسة' : 'School Theme Colors'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setAppearancePrimary(DEFAULT_SCHOOL_THEME.primary);
                      setAppearanceSecondary(DEFAULT_SCHOOL_THEME.secondary);
                      setAppearanceAccent(DEFAULT_SCHOOL_THEME.accent);
                    }}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {lang === 'ar' ? 'استعادة الافتراضي' : 'Reset Default'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {SCHOOL_THEME_PRESETS.map((preset) => {
                    const selected =
                      appearancePrimary === preset.primary &&
                      appearanceSecondary === preset.secondary &&
                      appearanceAccent === preset.accent;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setAppearancePrimary(preset.primary);
                          setAppearanceSecondary(preset.secondary);
                          setAppearanceAccent(preset.accent);
                        }}
                        className={`flex items-center gap-2 rounded-xl border p-2.5 text-start transition cursor-pointer ${
                          selected
                            ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex shrink-0 overflow-hidden rounded-md border border-slate-200">
                          <span className="h-5 w-3" style={{ backgroundColor: preset.primary }} />
                          <span className="h-5 w-3" style={{ backgroundColor: preset.secondary }} />
                          <span className="h-5 w-3" style={{ backgroundColor: preset.accent }} />
                        </span>
                        <span className="truncate text-xs font-semibold text-slate-800">
                          {lang === 'ar' ? preset.labelAr : preset.labelEn}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-3 gap-3 pt-1">
                  <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                    <span>{lang === 'ar' ? 'الرئيسي' : 'Primary'}</span>
                    <input
                      type="color"
                      value={appearancePrimary}
                      onChange={(e) => setAppearancePrimary(e.target.value.toUpperCase())}
                      className="h-7 w-10 cursor-pointer rounded border border-slate-200 bg-transparent p-0"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                    <span>{lang === 'ar' ? 'الثانوي' : 'Secondary'}</span>
                    <input
                      type="color"
                      value={appearanceSecondary}
                      onChange={(e) => setAppearanceSecondary(e.target.value.toUpperCase())}
                      className="h-7 w-10 cursor-pointer rounded border border-slate-200 bg-transparent p-0"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                    <span>{lang === 'ar' ? 'التمييز' : 'Accent'}</span>
                    <input
                      type="color"
                      value={appearanceAccent}
                      onChange={(e) => setAppearanceAccent(e.target.value.toUpperCase())}
                      className="h-7 w-10 cursor-pointer rounded border border-slate-200 bg-transparent p-0"
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setAppearanceSchool(null)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={savingAppearance || uploadingBgImage}
                  onClick={() => void handleSaveSchoolAppearance()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  {savingAppearance
                    ? lang === 'ar'
                      ? 'جارٍ الحفظ…'
                      : 'Saving…'
                    : lang === 'ar'
                      ? 'حفظ مظهر المدرسة'
                      : 'Save School Appearance'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (tab === 'teachers') {
    const staffMembers = [...admins, ...teachers];
    const staffList = isOwnerOrAdmin
      ? [...staffMembers, ...parents]
      : staffMembers.filter(
          (u) => u.id === currentUser.id || supervisedStaffIds.has(u.id),
        );
    const isStaffNewRole = newRole === 'teacher' || newRole === 'admin';

    const creatableSubjects = isOwnerOrAdmin
      ? subjects
      : isHoD
        ? editableSubjects.length > 0
          ? editableSubjects
          : subjects
        : headedSubjects;

    const visibleDepartments = isOwnerOrAdmin ? departments : headedDepts;
    const visibleSubjectCards = isOwnerOrAdmin
      ? subjects
      : isHoD
        ? editableSubjects
        : headedSubjects;

    const canManageStaffMember = (target: UserProfile) => {
      if (target.id === currentUser.id) return false;
      if (isOwner) return target.role !== 'owner';
      if (isOwnerOrAdmin) return target.role !== 'owner' && (getHierarchyRank(target, departments, subjects) < actorRank || target.role === 'teacher');
      return supervisedStaffIds.has(target.id);
    };

    const allowedTitlesForForm = isOwner
      ? ['Principal', 'School Admin', 'Head of Department', 'Department Staff', 'Head of Subject', 'Subject Staff', 'Subject Teacher']
      : isOwnerOrAdmin
        ? [
            ...(actorRank >= 4 ? ['School Admin'] : []),
            'Head of Department',
            'Department Staff',
            'Head of Subject',
            'Subject Staff',
            'Subject Teacher',
          ]
        : isHoD
          ? ['Head of Subject', 'Department Staff', 'Subject Staff', 'Subject Teacher']
          : ['Subject Staff', 'Subject Teacher'];

    const resolvedStaffTitle = allowedTitlesForForm.includes(newStaffTitle)
      ? newStaffTitle
      : newRole === 'admin'
        ? allowedTitlesForForm[0]
        : 'Subject Staff';

    const scopedRegisterUser = async (e: React.FormEvent) => {
      e.preventDefault();
      setCreatingUser(true);
      try {
        const isStaffRole = newRole === 'teacher' || newRole === 'admin';
        const effectiveSubjectIds =
          isHoS && !isHoD && !isOwnerOrAdmin && newTeacherSubjectIds.length === 0
            ? headedSubjects.map((s) => s.id)
            : newTeacherSubjectIds;
        const effectiveDeptId =
          isHoD && !isOwnerOrAdmin
            ? newDepartmentId || headedDepts[0]?.id || null
            : newDepartmentId || null;

        await apiRequest('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            role: newRole,
            full_name: newName,
            username: newRole === 'student' ? newUsername : undefined,
            email: newRole !== 'student' ? newEmail : undefined,
            password: newPassword,
            school_id: newSchoolId || currentUser.school_id || null,
            class_id: newRole === 'student' ? newClassId || null : null,
            teacher_id: newRole === 'student' && newStudentTeacherId ? newStudentTeacherId : undefined,
            staff_title: isStaffRole ? resolvedStaffTitle : undefined,
            department_id: isStaffRole ? effectiveDeptId : null,
            subject_ids: isStaffRole ? effectiveSubjectIds : undefined,
            student_username: newRole === 'parent' ? newParentChildUsername : undefined,
          }),
        });
        onNotify(`${isStaffRole ? resolvedStaffTitle : newRole.toUpperCase()} account created!`, 'success');
        setNewName('');
        setNewUsername('');
        setNewEmail('');
        setNewPassword('');
        setNewStudentTeacherId('');
        setNewDepartmentId('');
        setNewTeacherSubjectIds([]);
        setNewParentChildUsername('');
        await onRefresh();
      } catch (err: any) {
        onNotify(err.message, 'error');
      } finally {
        setCreatingUser(false);
      }
    };

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {isOwnerOrAdmin
              ? lang === 'ar' ? 'القيادة والأقسام وهيئة التدريس' : 'Leadership, Departments & Staff'
              : isHoD
                ? lang === 'ar' ? 'موظفو القسم ورؤساء المواد' : 'Department Staff & Subject Heads'
                : lang === 'ar' ? 'فريق المادة الدراسية' : 'My Subject Staff'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {isOwnerOrAdmin
              ? lang === 'ar'
                ? 'أدر الهيكل الإداري، واستورد المعلمين من ملفات إكسل أو PDF، وأصدر بطاقات دخول المعلمين، وتابع الحسابات المحذوفة.'
                : 'Manage leadership, batch-import teachers from Excel or PDF with auto school logins, print teacher login cards, and oversee staff access.'
              : isHoD
                ? lang === 'ar'
                  ? 'صلاحية كاملة على رؤساء المواد والمعلمين في قسمك.'
                  : 'Full access to your department’s Heads of Subjects, staff accounts, subject assignments, and teaching workspace.'
                : lang === 'ar'
                  ? 'صلاحية كاملة على معلمي مادتك والجداول والمواد وبنك الأسئلة.'
                  : 'Full access to your subject’s staff accounts, assignments, schedule slots, materials, and question bank.'}
          </p>
        </div>

        {/* School Leadership Hierarchy Chain */}
        <CollapsibleSection
          title={lang === 'ar' ? 'التسلسل القيادي للمدرسة' : 'School Leadership Hierarchy'}
          meta={`${getHierarchyLabel(currentUser, departments, subjects)} · ${
            lang === 'ar'
              ? `${supervisedStaffIds.size} موظف`
              : `${supervisedStaffIds.size} supervised`
          }`}
          icon={<ShieldCheck className="h-4 w-4" />}
          tone="teal"
          compact
          defaultOpen={false}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex-1 min-w-[min(100%,240px)]">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-800">
                <span className={`rounded-lg px-2.5 py-1 border ${actorRank >= 4 ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'}`}>
                  {lang === 'ar' ? '١. مدير المدرسة' : '1. Principal'}
                </span>
                <span className="text-slate-400">→</span>
                <span className={`rounded-lg px-2.5 py-1 border ${actorRank === 2 ? 'bg-teal-700 text-white border-teal-700' : 'bg-white border-slate-200'}`}>
                  {lang === 'ar' ? '٢. رؤساء الأقسام' : '2. Heads of Departments'}
                </span>
                <span className="text-slate-400">→</span>
                <span className={`rounded-lg px-2.5 py-1 border ${actorRank === 1 ? 'bg-blue-700 text-white border-blue-700' : 'bg-white border-slate-200'}`}>
                  {lang === 'ar' ? '٣. رؤساء المواد' : '3. Heads of Subjects'}
                </span>
                <span className="text-slate-400">→</span>
                <span className="rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-slate-600">
                  {lang === 'ar' ? '٤. المعلمون وهيئة التدريس' : '4. Department & Subject Staff'}
                </span>
              </div>
            </div>
            <div className="text-end text-xs">
              <p className="font-bold text-teal-900">
                {lang === 'ar' ? 'مستواك:' : 'Your Level:'} {getHierarchyLabel(currentUser, departments, subjects)}
              </p>
              <p className="text-teal-700 tabular-nums">
                {lang === 'ar'
                  ? `تشرف على ${supervisedStaffIds.size} موظف`
                  : `Supervising ${supervisedStaffIds.size} staff member${supervisedStaffIds.size === 1 ? '' : 's'}`}
              </p>
            </div>
          </div>
        </CollapsibleSection>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">{isOwnerOrAdmin ? (lang === 'ar' ? 'الأقسام' : 'Departments') : (lang === 'ar' ? 'أقسامي' : 'My Departments')}</p>
            <p className="mt-1 font-mono-num text-2xl font-bold text-teal-700">{visibleDepartments.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">{lang === 'ar' ? 'المديرون والرؤساء' : 'Principals & Heads'}</p>
            <p className="mt-1 font-mono-num text-2xl font-bold text-slate-900">
              {
                staffMembers.filter(
                  (u) => getHierarchyRank(u, departments, subjects) >= 1,
                ).length
              }
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">
              {isOwnerOrAdmin ? (lang === 'ar' ? 'إجمالي المعلمين' : 'Total Teachers') : (lang === 'ar' ? 'الفريق المُشرف عليه' : 'Supervised Staff')}
            </p>
            <p className="mt-1 font-mono-num text-2xl font-bold text-blue-700">
              {isOwnerOrAdmin ? teachers.length : supervisedStaffIds.size}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">
              {!hideSubscriptionUi && isOwner
                ? lang === 'ar' ? 'حسابات معفاة' : 'Fee-Waived Accounts'
                : lang === 'ar' ? 'المواد المُدارة' : 'Managed Subjects'}
            </p>
            <p className="mt-1 font-mono-num text-2xl font-bold text-emerald-600">
              {!hideSubscriptionUi && isOwner
                ? users.filter(
                    (u) =>
                      u.subscription_waived &&
                      (u.role === 'teacher' || u.role === 'parent' || u.role === 'student'),
                  ).length
                : visibleSubjectCards.length}
            </p>
          </div>
        </div>

        {/* Batch Import Teachers from Excel or PDF */}
        {canAdd && isOwnerOrAdmin && (
          <CollapsibleSection
            title={
              lang === 'ar'
                ? 'استيراد المعلمين من ملف إكسل أو PDF وإصدار بطاقات الدخول'
                : 'Import Teachers from Excel / PDF & Generate Login Cards'
            }
            subtitle={
              lang === 'ar'
                ? 'ارفع (.xlsx / .xls / .csv / .pdf) لإنشاء حسابات وبطاقات دخول المعلمين تلقائياً.'
                : 'Upload .xlsx, .xls, .csv, or .pdf to auto-generate school logins & printable Teacher Cards.'
            }
            icon={<FileSpreadsheet className="h-4 w-4" />}
            tone="emerald"
            compact
            defaultOpen={false}
            headerActions={
              <button
                type="button"
                onClick={downloadTeacherExcelTemplate}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-teal-600" />
                {lang === 'ar' ? 'نموذج إكسل للمعلمين' : 'Teacher Template'}
              </button>
            }
            bodyClassName="space-y-3"
          >

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {departments.length > 0 && (
                <select
                  value={teacherImportDefaultDeptId}
                  onChange={(e) => setTeacherImportDefaultDeptId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="">
                    {lang === 'ar' ? 'القسم الافتراضي (اختياري)' : 'Default Department (optional)'}
                  </option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
              <label className="flex items-start gap-2.5 rounded-xl border border-teal-200 bg-teal-50/50 px-3 py-2 cursor-pointer hover:bg-teal-50">
                <input
                  type="checkbox"
                  checked={teacherAutoGenerateCreds}
                  onChange={(e) => setTeacherAutoGenerateCreds(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-teal-400 text-teal-700 cursor-pointer shrink-0"
                />
                <span className="text-xs font-semibold text-teal-950 break-words">
                  {lang === 'ar'
                    ? `إنشاء بريد (name.surname@${getSchoolInitials(getCardsBranding().schoolName)}.com) وكلمة مرور تلقائياً للمعلمين`
                    : `Auto-generate name.surname@${getSchoolInitials(getCardsBranding().schoolName)}.com logins & passwords`}
                </span>
              </label>
            </div>

            <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-400 bg-emerald-50/40 px-3 py-3 text-xs font-semibold text-emerald-950 hover:bg-emerald-50 cursor-pointer">
              <Upload className="h-4 w-4 text-emerald-700 shrink-0" />
              <span className="truncate">
                {teacherImportFileName
                  ? lang === 'ar'
                    ? `تم اختيار الملف: ${teacherImportFileName}`
                    : `Selected: ${teacherImportFileName}`
                  : lang === 'ar'
                    ? 'اختر ملف إكسل أو PDF لقائمة المعلمين (.xlsx, .xls, .csv, .pdf)'
                    : 'Choose Teacher Excel / CSV / PDF File (.xlsx, .xls, .csv, .pdf)'}
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  e.target.value = '';
                  void handleTeacherFileChange(f);
                }}
              />
            </label>

            {teacherImportError && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 break-words">
                {teacherImportError}
              </p>
            )}

            {teacherImportRows.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900 tabular-nums">
                    {lang === 'ar'
                      ? `معاينة (${teacherImportRows.length} معلم)`
                      : `Preview (${teacherImportRows.length} teacher${teacherImportRows.length === 1 ? '' : 's'})`}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setTeacherImportRows([]);
                      setTeacherImportFileName('');
                      setTeacherImportError('');
                    }}
                    className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                  >
                    {lang === 'ar' ? 'مسح' : 'Clear'}
                  </button>
                </div>
                <div className="max-h-56 space-y-2 overflow-y-auto">
                  {teacherImportRows.map((row, idx) => (
                    <div key={row.localId} className="rounded-lg border border-slate-200 bg-white p-2.5 grid grid-cols-1 gap-2 sm:grid-cols-12 items-center text-xs">
                      <input
                        type="text"
                        dir="auto"
                        value={row.full_name}
                        onChange={(e) =>
                          setTeacherImportRows((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, full_name: e.target.value } : item)),
                          )
                        }
                        placeholder={lang === 'ar' ? 'اسم المعلم' : 'Full Name'}
                        className="rounded border border-slate-200 px-2 py-1 text-xs font-semibold sm:col-span-4"
                      />
                      <input
                        type="text"
                        dir="auto"
                        value={row.staff_title}
                        onChange={(e) =>
                          setTeacherImportRows((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, staff_title: e.target.value } : item)),
                          )
                        }
                        placeholder={lang === 'ar' ? 'المسمى الوظيفي' : 'Title'}
                        className="rounded border border-slate-200 px-2 py-1 text-xs sm:col-span-3"
                      />
                      <input
                        type="text"
                        dir="auto"
                        value={row.subject_names}
                        onChange={(e) =>
                          setTeacherImportRows((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, subject_names: e.target.value } : item)),
                          )
                        }
                        placeholder={lang === 'ar' ? 'المواد (اختياري)' : 'Subjects (optional)'}
                        className="rounded border border-slate-200 px-2 py-1 text-xs sm:col-span-4"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setTeacherImportRows((prev) => prev.filter((item) => item.localId !== row.localId))
                        }
                        className="text-slate-400 hover:text-rose-600 cursor-pointer sm:col-span-1 justify-self-end"
                        aria-label={`Remove teacher row ${idx + 1}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={importingTeachers}
                  onClick={() => void handleImportBulkTeachers()}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {importingTeachers
                    ? lang === 'ar' ? 'جارٍ استيراد المعلمين…' : 'Importing Teachers…'
                    : lang === 'ar'
                      ? `استيراد ${teacherImportRows.length} معلم وإنشاء بيانات الدخول`
                      : `Import ${teacherImportRows.length} Teacher(s)`}
                </button>
              </div>
            )}

            {teacherGeneratedCreds.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-emerald-300 bg-emerald-50/70 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-emerald-950">
                      {lang === 'ar'
                        ? `تم إنشاء بيانات دخول المعلمين (${teacherGeneratedCreds.length})`
                        : `Generated Teacher Logins (${teacherGeneratedCreds.length})`}
                    </p>
                    <p className="mt-0.5 text-[11px] text-emerald-800">
                      {lang === 'ar'
                        ? 'نزّل جدول الإكسل أو بطاقات المعلمين PDF (QR) الآن.'
                        : 'Download the Excel logins sheet or printable Teacher Cards PDF below.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const txt = teacherGeneratedCreds
                          .map((c) => `${c.full_name} | Login: ${c.email || c.username} | Password: ${c.password}`)
                          .join('\n');
                        try {
                          await navigator.clipboard.writeText(txt);
                          setCopiedTeacherCreds(true);
                        } catch {}
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                    >
                      {copiedTeacherCreds ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {lang === 'ar' ? (copiedTeacherCreds ? 'تم النسخ' : 'نسخ الكل') : copiedTeacherCreds ? 'Copied' : 'Copy All'}
                    </button>
                    <button
                      type="button"
                      onClick={downloadGeneratedTeacherCredentialsExcel}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      {lang === 'ar' ? 'تنزيل إكسل' : 'Download Excel'}
                    </button>
                    <button
                      type="button"
                      disabled={generatingTeacherCardsPdf}
                      onClick={() => void handleDownloadGeneratedTeacherCardsPdf()}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0F2942] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0F5257] disabled:opacity-50 cursor-pointer"
                    >
                      <QrCode className="h-3 w-3 text-amber-300" />
                      {generatingTeacherCardsPdf
                        ? lang === 'ar' ? 'جارٍ التحضير…' : 'Preparing…'
                        : lang === 'ar' ? 'بطاقات المعلمين PDF (QR)' : 'Teacher Cards PDF (QR)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeacherGeneratedCreds([])}
                      className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-200/60 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="max-h-52 overflow-auto rounded-lg border border-emerald-200 bg-white">
                  <table className="w-full min-w-[420px] text-start text-[11px]">
                    <thead className="sticky top-0 bg-emerald-50 text-emerald-900 font-bold">
                      <tr>
                        <th className="px-2.5 py-1.5 text-start">{lang === 'ar' ? 'الاسم' : 'Name'}</th>
                        <th className="px-2.5 py-1.5 text-start">{lang === 'ar' ? 'البريد / اسم المستخدم' : 'Email / Username'}</th>
                        <th className="px-2.5 py-1.5 text-start">{lang === 'ar' ? 'كلمة المرور' : 'Password'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-100">
                      {teacherGeneratedCreds.map((item) => (
                        <tr key={item.user_id}>
                          <td dir="auto" className="px-2.5 py-1.5 font-semibold text-slate-900">{item.full_name}</td>
                          <td dir="ltr" className="px-2.5 py-1.5 font-mono font-semibold text-teal-800">{item.email || item.username}</td>
                          <td dir="ltr" className="px-2.5 py-1.5 font-mono font-bold text-slate-900">{item.password}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </CollapsibleSection>
        )}

        {/* Provision Staff / Leadership Account */}
        {canAdd && (
          <CollapsibleSection
            title={
              isOwnerOrAdmin
                ? lang === 'ar' ? 'إضافة مدير أو رئيس قسم أو رئيس مادة أو معلم أو ولي أمر' : 'Add Principal, Dept Head, Subject Head, Staff, or Parent'
                : isHoD
                  ? lang === 'ar' ? 'إضافة رئيس مادة أو عضو هيئة تدريس بالقسم' : 'Add Head of Subject or Department Staff'
                  : lang === 'ar' ? 'إضافة معلم للمادة' : 'Add Subject Staff'
            }
            icon={<UserPlus className="h-4 w-4" />}
            tone="indigo"
            compact
            defaultOpen={false}
          >
            <form onSubmit={scopedRegisterUser} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              value={newRole}
              onChange={(e) => {
                const nextRole = e.target.value as UserRole;
                setNewRole(nextRole);
                if (nextRole === 'admin') setNewStaffTitle(isOwner ? 'Principal' : 'School Admin');
                if (nextRole === 'teacher') setNewStaffTitle('Subject Staff');
              }}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="teacher">{lang === 'ar' ? 'معلم / هيئة تدريس' : 'Teacher / Academic Staff'}</option>
              {(isOwner || (isOwnerOrAdmin && actorRank >= 4)) && (
                <option value="admin">{lang === 'ar' ? 'مدير مدرسة / مسؤول' : 'Principal / School Admin'}</option>
              )}
              <option value="student">{lang === 'ar' ? 'طالب' : 'Student'}</option>
              <option value="parent">{lang === 'ar' ? 'ولي أمر' : 'Parent'}</option>
            </select>

            {isStaffNewRole && (
              <select
                value={resolvedStaffTitle}
                onChange={(e) => setNewStaffTitle(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {allowedTitlesForForm.map((title) => (
                  <option key={title} value={title}>
                    {title}
                  </option>
                ))}
              </select>
            )}

            <input
              type="text"
              dir="auto"
              required
              placeholder={lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {newRole === 'student' ? (
              <>
                <input
                  type="text"
                  dir="ltr"
                  required
                  placeholder={lang === 'ar' ? 'اسم المستخدم للطالب' : 'Student Username'}
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={newClassId}
                  onChange={(e) => setNewClassId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">{lang === 'ar' ? 'تعيين فصل (اختياري)' : 'Assign Class (optional)'}</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <input
                type="email"
                dir="ltr"
                required
                placeholder={lang === 'ar' ? 'البريد الإلكتروني' : 'Email'}
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            )}
            <input
              type="password"
              dir="ltr"
              required
              minLength={6}
              placeholder={lang === 'ar' ? 'كلمة المرور (6 أحرف على الأقل)' : 'Password (min 6)'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {isOwner && (
              <select
                value={newSchoolId}
                onChange={(e) => setNewSchoolId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">{lang === 'ar' ? 'اختر المدرسة' : 'Select School'}</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}

            {isStaffNewRole && (isOwnerOrAdmin || isHoD) && (
              <select
                value={isHoD && !isOwnerOrAdmin ? newDepartmentId || headedDepts[0]?.id || '' : newDepartmentId}
                onChange={(e) => setNewDepartmentId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {isOwnerOrAdmin && <option value="">{lang === 'ar' ? 'تعيين قسم (اختياري)' : 'Assign Department (optional)'}</option>}
                {(isOwnerOrAdmin ? departments : headedDepts).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="submit"
              disabled={creatingUser}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              {creatingUser
                ? lang === 'ar' ? 'جارٍ الإنشاء…' : 'Creating…'
                : lang === 'ar' ? 'إنشاء الحساب' : 'Create Account'}
            </button>

            {isStaffNewRole && creatableSubjects.length > 0 && (
              <div className="sm:col-span-3 rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-700">
                    {lang === 'ar'
                      ? `تعيين المواد (${newTeacherSubjectIds.length} مختارة)`
                      : `Assign Subject(s) (${newTeacherSubjectIds.length} selected)`}
                  </p>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setSubjectAssignmentMode('single');
                        setNewTeacherSubjectIds((prev) => (prev.length > 0 ? [prev[0]] : []));
                      }}
                      className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                        subjectAssignmentMode === 'single'
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {lang === 'ar' ? 'مادة واحدة' : 'One Subject'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubjectAssignmentMode('multiple')}
                      className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                        subjectAssignmentMode === 'multiple'
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {lang === 'ar' ? 'عدة مواد' : 'Multiple Subjects'}
                    </button>
                  </div>
                </div>

                {subjectAssignmentMode === 'single' ? (
                  <select
                    value={newTeacherSubjectIds[0] || ''}
                    onChange={(e) =>
                      setNewTeacherSubjectIds(e.target.value ? [e.target.value] : [])
                    }
                    className="w-full sm:max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                  >
                    <option value="">
                      {isHoS && !isHoD && !isOwnerOrAdmin
                        ? `${lang === 'ar' ? 'افتراضياً:' : 'Defaults to'} ${headedSubjects.map((s) => s.name).join(', ')}`
                        : lang === 'ar' ? 'اختر مادة واحدة (اختياري)…' : 'Select 1 subject (optional)…'}
                    </option>
                    {creatableSubjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.icon} {sub.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-3">
                      {creatableSubjects.map((sub) => {
                        const checked = newTeacherSubjectIds.includes(sub.id);
                        return (
                          <label key={sub.id} className="inline-flex items-center gap-1.5 text-xs text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setNewTeacherSubjectIds((prev) =>
                                  checked ? prev.filter((id) => id !== sub.id) : [...prev, sub.id],
                                )
                              }
                            />
                            <span>
                              {sub.icon} {sub.name}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setNewTeacherSubjectIds(creatableSubjects.map((s) => s.id))}
                        className="text-teal-700 hover:underline cursor-pointer"
                      >
                        {lang === 'ar' ? `تحديد الكل (${creatableSubjects.length})` : `Select All (${creatableSubjects.length})`}
                      </button>
                      {newTeacherSubjectIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setNewTeacherSubjectIds([])}
                          className="text-slate-500 hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'مسح' : 'Clear'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </form>
        </CollapsibleSection>
        )}

        {/* Departments & Subject Leadership */}
        <CollapsibleSection
          title={lang === 'ar' ? 'الأقسام ورؤساء الأقسام والمواد' : 'Departments & Subject Leadership'}
          meta={`${visibleDepartments.length} ${lang === 'ar' ? 'أقسام' : 'depts'} · ${visibleSubjectCards.length} ${lang === 'ar' ? 'مواد' : 'subjects'}`}
          icon={<Users className="h-4 w-4" />}
          compact
          defaultOpen={false}
        >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {(isOwnerOrAdmin || isHoD) && (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/40 p-4 sm:p-5 min-w-0 lg:col-span-5">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {lang === 'ar' ? 'الأقسام ورؤساء الأقسام' : 'Departments & Heads of Department'}
                </h3>
                <p className="text-xs text-slate-500 break-words">
                  {isOwnerOrAdmin
                    ? lang === 'ar'
                      ? 'أنشئ أقساماً أكاديمية وعيّن رئيس القسم واربط المواد وهيئة التدريس.'
                      : 'Create academic departments, assign a Head of Department, link subjects, and manage department staff.'
                    : lang === 'ar'
                      ? 'أدر المعلمين والمواد داخل قسمك.'
                      : 'Manage staff and subjects within your department.'}
                </p>
              </div>

              {isOwnerOrAdmin && canAdd && (
                <form onSubmit={handleCreateDepartment} className="space-y-3 border-b border-slate-200 pb-4">
                  <input
                    type="text"
                    dir="auto"
                    required
                    placeholder={lang === 'ar' ? 'اسم القسم (مثال: العلوم، اللغات)' : 'Department Name (e.g. STEM, Languages)'}
                    value={deptName}
                    onChange={(e) => setDeptName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    dir="auto"
                    placeholder={lang === 'ar' ? 'وصف مختصر (اختياري)' : 'Description (optional)'}
                    value={deptDesc}
                    onChange={(e) => setDeptDesc(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <select
                    value={deptHeadId}
                    onChange={(e) => setDeptHeadId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">{lang === 'ar' ? 'اختر رئيس القسم (اختياري)' : 'Select Head of Department (optional)'}</option>
                    {staffMembers
                      .filter((u) => getHierarchyRank(u, departments, subjects) < 3)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name} ({getHierarchyLabel(u, departments, subjects)})
                        </option>
                      ))}
                  </select>

                  {staffMembers.length > 0 && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="mb-1.5 text-xs font-semibold text-slate-700">
                        {lang === 'ar' ? 'أعضاء القسم' : 'Department Staff'}
                      </p>
                      <div className="flex flex-wrap gap-2.5 max-h-28 overflow-y-auto">
                        {staffMembers
                          .filter((u) => getHierarchyRank(u, departments, subjects) < 3)
                          .map((u) => {
                            const checked = deptStaffIds.includes(u.id);
                            return (
                              <label key={u.id} className="inline-flex items-center gap-1.5 text-xs text-slate-800 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setDeptStaffIds((prev) =>
                                      checked ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                                    )
                                  }
                                />
                                <span>{u.full_name}</span>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={creatingDept}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {creatingDept
                      ? lang === 'ar' ? 'جارٍ الإنشاء…' : 'Creating…'
                      : lang === 'ar' ? 'إنشاء القسم' : 'Create Department'}
                  </button>
                </form>
              )}

              <div className="space-y-3 max-h-96 overflow-y-auto">
                {visibleDepartments.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {lang === 'ar' ? 'لا توجد أقسام مضافة بعد.' : 'No departments assigned yet.'}
                  </p>
                ) : (
                  visibleDepartments.map((dept) => {
                    const headName = users.find((u) => u.id === dept.head_user_id)?.full_name;
                    const deptSubjects = getDepartmentSubjectIds(dept, users, subjects);
                    const assignableStaff = staffMembers.filter(
                      (u) =>
                        u.id === dept.head_user_id ||
                        getHierarchyRank(u, departments, subjects) < (isOwnerOrAdmin ? 3 : actorRank),
                    );
                    return (
                      <div key={dept.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-slate-900">{dept.name}</p>
                            <p className="text-[11px] text-slate-500">
                              {headName
                                ? lang === 'ar' ? `الرئيس: ${headName}` : `Head: ${headName}`
                                : lang === 'ar' ? 'بدون رئيس' : 'No Head assigned'}{' '}
                              · {dept.staff_ids.length} {lang === 'ar' ? 'معلم' : 'staff'} · {deptSubjects.size}{' '}
                              {lang === 'ar' ? 'مادة' : 'subject(s)'}
                            </p>
                          </div>
                          {isOwnerOrAdmin && !readOnly && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/departments/${dept.id}`, { method: 'DELETE' });
                                onNotify(`Removed department "${dept.name}".`, 'info');
                                await onRefresh();
                              }}
                              className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                            >
                              {lang === 'ar' ? 'حذف' : 'Remove'}
                            </button>
                          )}
                        </div>

                        {isOwnerOrAdmin && !readOnly && (
                          <select
                            value={dept.head_user_id || ''}
                            onChange={(e) =>
                              handleUpdateDepartment(dept.id, { head_user_id: e.target.value || null })
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="">{lang === 'ar' ? 'تعيين رئيس القسم…' : 'Assign Head of Department…'}</option>
                            {staffMembers
                              .filter((u) => getHierarchyRank(u, departments, subjects) < 3)
                              .map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.full_name}
                                </option>
                              ))}
                          </select>
                        )}

                        <div>
                          <p className="mb-1 text-[11px] font-semibold text-slate-600">
                            {lang === 'ar' ? 'مواد القسم' : 'Department Subjects'}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {subjects.map((sub) => {
                              const linked = (dept.subject_ids || []).includes(sub.id);
                              return (
                                <label key={sub.id} className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={linked}
                                    disabled={readOnly}
                                    onChange={() => {
                                      const current = dept.subject_ids || [];
                                      const next = linked
                                        ? current.filter((id) => id !== sub.id)
                                        : [...current, sub.id];
                                      handleUpdateDepartment(dept.id, { subject_ids: next });
                                    }}
                                  />
                                  <span>{sub.icon} {sub.name}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <p className="mb-1 text-[11px] font-semibold text-slate-600">
                            {lang === 'ar' ? 'معلمو القسم' : 'Department Staff'}
                          </p>
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            {assignableStaff.map((u) => {
                              const checked = dept.staff_ids.includes(u.id);
                              const lockedHead = u.id === dept.head_user_id && !isOwnerOrAdmin;
                              return (
                                <label key={u.id} className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={readOnly || lockedHead}
                                    onChange={() => {
                                      const next = checked
                                        ? dept.staff_ids.filter((id) => id !== u.id)
                                        : [...dept.staff_ids, u.id];
                                      handleUpdateDepartment(dept.id, { staff_ids: next });
                                    }}
                                  />
                                  <span>{u.full_name}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Subject Leadership: Heads of Subjects & Subject Staff */}
          <div className={`space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 ${isOwnerOrAdmin || isHoD ? 'lg:col-span-7' : 'lg:col-span-12'}`}>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {lang === 'ar' ? 'رؤساء المواد ومعلمو كل مادة' : 'Heads of Subjects & Subject Staff'}
              </h3>
              <p className="text-xs text-slate-500 break-words">
                {isOwnerOrAdmin || isHoD
                  ? lang === 'ar'
                    ? 'عيّن رئيساً لكل مادة وحدد المعلمين المسندة إليهم مادة أو عدة مواد.'
                    : 'Designate a Head of Subject and assign Subject Staff. Any staff member can hold one or multiple subjects across cards.'
                  : lang === 'ar'
                    ? 'أضف أو أزل المعلمين الذين يدرسون موادك.'
                    : 'Add or remove Subject Staff teaching your headed subject(s).'}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {visibleSubjectCards.map((sub) => {
                const subStaff = staffMembers.filter((u) => (u.subject_ids || []).includes(sub.id));
                const headUser = users.find((u) => u.id === sub.head_user_id);
                const canChangeHead = isOwnerOrAdmin || isHoD;
                const candidateHeadUsers = isOwnerOrAdmin
                  ? staffMembers.filter((u) => getHierarchyRank(u, departments, subjects) < 3)
                  : staffMembers.filter(
                      (u) =>
                        u.id === currentUser.id ||
                        (supervisedStaffIds.has(u.id) && getHierarchyRank(u, departments, subjects) < 2),
                    );
                const candidateStaffUsers = isOwnerOrAdmin
                  ? staffMembers
                  : staffMembers.filter(
                      (u) => u.id === currentUser.id || getHierarchyRank(u, departments, subjects) < actorRank,
                    );

                return (
                  <div key={sub.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {sub.icon} {sub.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {headUser
                          ? lang === 'ar' ? `رئيس المادة: ${headUser.full_name}` : `Head of Subject: ${headUser.full_name}`
                          : lang === 'ar' ? 'بدون رئيس مادة' : 'No Head of Subject assigned'}{' '}
                        · {subStaff.length} {lang === 'ar' ? 'معلم' : 'staff'}
                      </p>
                    </div>

                    {canChangeHead && !readOnly && (
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                          {lang === 'ar' ? 'رئيس المادة' : 'Head of Subject'}
                        </label>
                        <select
                          value={sub.head_user_id || ''}
                          onChange={(e) =>
                            handleUpdateSubjectLeadership(sub.id, {
                              head_user_id: e.target.value || null,
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="">{lang === 'ar' ? 'غير معين' : 'Unassigned'}</option>
                          {candidateHeadUsers.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.full_name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <p className="mb-1 text-[11px] font-semibold text-slate-600">
                        {lang === 'ar' ? 'معلمو المادة' : 'Subject Staff'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {candidateStaffUsers.map((u) => {
                          const checked = (u.subject_ids || []).includes(sub.id);
                          const lockedSelfHead = u.id === sub.head_user_id && !isOwnerOrAdmin && !isHoD;
                          return (
                            <label key={u.id} className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={readOnly || lockedSelfHead}
                                onChange={() => {
                                  const currentStaffIds = subStaff.map((s) => s.id);
                                  const nextStaffIds = checked
                                    ? currentStaffIds.filter((id) => id !== u.id)
                                    : [...currentStaffIds, u.id];
                                  handleUpdateSubjectLeadership(sub.id, { staff_ids: nextStaffIds });
                                }}
                              />
                              <span>{u.full_name}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        </CollapsibleSection>

        {/* Staff Directory Table */}
        <CollapsibleSection
          title={
            isOwnerOrAdmin
              ? lang === 'ar' ? 'دليل الهيئة التدريسية وأولياء الأمور' : 'Staff & Parent Directory'
              : lang === 'ar' ? 'دليل الفريق المُشرف عليه' : 'Supervised Team Directory'
          }
          meta={String(staffList.length)}
          icon={<Users className="h-4 w-4" />}
          defaultOpen
          headerActions={
            isOwnerOrAdmin && !readOnly && staffMembers.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setTeacherCardsResetMissingPasswords(false);
                  setTeacherCardsModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2942] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F5257] cursor-pointer whitespace-nowrap"
              >
                <QrCode className="h-3.5 w-3.5 text-amber-300" />
                {lang === 'ar' ? 'بطاقات المعلمين PDF (QR)' : 'Teacher Cards PDF (QR)'}
              </button>
            ) : undefined
          }
          bodyClassName="min-w-0 overflow-hidden"
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'الاسم والمُنشئ' : 'Name'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'المسمى الوظيفي' : 'Hierarchy & Title'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'القسم' : 'Department'}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'المواد المسندة' : 'Assigned Subjects'}</th>
                  {!hideSubscriptionUi && <th className="px-3 py-2.5 whitespace-nowrap">{lang === 'ar' ? 'الحالة' : 'Status'}</th>}
                  <th className="px-3 py-2.5 text-end whitespace-nowrap">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffList.map((u) => {
                  const isStaffAccount = u.role === 'teacher' || u.role === 'admin';
                  const canManageRow = !readOnly && canManageStaffMember(u);
                  const canInspectRow = !readOnly && Boolean(onInspectStaff) && supervisedStaffIds.has(u.id);
                  const rowSubjectsScope = isOwnerOrAdmin
                    ? subjects
                    : isHoD
                      ? editableSubjects.length > 0
                        ? editableSubjects
                        : subjects
                      : headedSubjects;
                  const rowTitleOptions = isOwner
                    ? ['Principal', 'School Admin', 'Head of Department', 'Department Staff', 'Head of Subject', 'Subject Staff', 'Subject Teacher']
                    : isOwnerOrAdmin
                      ? ['School Admin', 'Head of Department', 'Department Staff', 'Head of Subject', 'Subject Staff', 'Subject Teacher']
                      : isHoD
                        ? ['Head of Subject', 'Department Staff', 'Subject Staff', 'Subject Teacher']
                        : ['Subject Staff', 'Subject Teacher'];

                  return (
                    <tr key={u.id}>
                      <td className="px-3 py-3 font-medium text-slate-900 max-w-[250px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="shrink-0">
                            <UserAvatar name={u.full_name} avatarUrl={u.avatar_url} size="sm" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{u.full_name}</span>
                              {u.id === currentUser.id && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 shrink-0">
                                  {lang === 'ar' ? 'أنت' : 'You'}
                                </span>
                              )}
                            </div>
                            <span dir="ltr" className="block truncate text-xs text-slate-400">{u.email}</span>
                            {u.created_by_name && (
                              <span className="block truncate text-[11px] text-slate-500">
                                {lang === 'ar' ? `أضافه: ${u.created_by_name}` : `Added by: ${u.created_by_name}`}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {isStaffAccount && canManageRow ? (
                          <select
                            value={u.staff_title || getHierarchyLabel(u, departments, subjects)}
                            onChange={async (e) => {
                              const nextTitle = e.target.value;
                              const nextRole =
                                nextTitle === 'Principal' || nextTitle === 'School Admin'
                                  ? 'admin'
                                  : u.role === 'admin' && isOwner
                                    ? 'teacher'
                                    : undefined;
                              await apiRequest(`/api/users/${u.id}/staff-role`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  staff_title: nextTitle,
                                  ...(nextRole ? { role: nextRole } : {}),
                                }),
                              });
                              onNotify(`Updated role title for ${u.full_name}.`, 'success');
                              await onRefresh();
                            }}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
                          >
                            {!rowTitleOptions.includes(u.staff_title || '') && (
                              <option value={u.staff_title || getHierarchyLabel(u, departments, subjects)}>
                                {u.staff_title || getHierarchyLabel(u, departments, subjects)}
                              </option>
                            )}
                            {rowTitleOptions.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                            {getHierarchyLabel(u, departments, subjects)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {isStaffAccount && isOwnerOrAdmin && canManageRow ? (
                          <select
                            value={u.department_id || ''}
                            onChange={async (e) => {
                              await apiRequest(`/api/users/${u.id}/staff-role`, {
                                method: 'PATCH',
                                body: JSON.stringify({ department_id: e.target.value || null }),
                              });
                              onNotify(`Updated department for ${u.full_name}.`, 'success');
                              await onRefresh();
                            }}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                          >
                            <option value="">{lang === 'ar' ? 'بدون قسم' : 'No Department'}</option>
                            {departments.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        ) : isStaffAccount ? (
                          <span className="text-slate-700">
                            {departments.find((d) => d.id === u.department_id)?.name || '—'}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {isStaffAccount ? (
                          canManageRow ? (
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap gap-2">
                                {rowSubjectsScope.map((sub) => {
                                  const checked = (u.subject_ids || []).includes(sub.id);
                                  return (
                                    <label key={sub.id} className="inline-flex items-center gap-1 text-slate-700 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => handleToggleTeacherSubject(u, sub.id)}
                                      />
                                      <span>{sub.name}</span>
                                    </label>
                                  );
                                })}
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                                <span className="tabular-nums font-medium">
                                  {lang === 'ar'
                                    ? `${(u.subject_ids || []).length} مادة`
                                    : (u.subject_ids || []).length === 1
                                      ? '1 subject'
                                      : `${(u.subject_ids || []).length} subjects`}
                                </span>
                                {rowSubjectsScope.length > 1 && (
                                  <>
                                    <span>·</span>
                                    <button
                                      type="button"
                                      onClick={() => handleSetTeacherSubjects(u, rowSubjectsScope.map((s) => s.id))}
                                      className="font-semibold text-teal-700 hover:underline cursor-pointer"
                                    >
                                      {lang === 'ar' ? 'الكل' : 'All'}
                                    </button>
                                  </>
                                )}
                                {(u.subject_ids || []).length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleSetTeacherSubjects(u, [])}
                                    className="font-semibold text-slate-500 hover:underline cursor-pointer"
                                  >
                                    {lang === 'ar' ? 'مسح' : 'Clear'}
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-600">
                              {(u.subject_ids || [])
                                .map((sid) => subjects.find((s) => s.id === sid)?.name)
                                .filter(Boolean)
                                .join(', ') || (lang === 'ar' ? 'الكل / غير معين' : 'All / Unassigned')}
                            </span>
                          )
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      {!hideSubscriptionUi && (
                        <td className="px-3 py-3 text-xs">
                          {u.role === 'teacher' || u.role === 'parent'
                            ? u.subscription_waived
                              ? u.waiver_expires_at
                                ? `${lang === 'ar' ? 'معفى حتى' : 'Waived until'} ${new Date(u.waiver_expires_at).toLocaleDateString()}`
                                : lang === 'ar' ? 'إعفاء مدى الحياة' : 'Fee Waived (Lifetime)'
                              : u.subscription_status === 'pending_payment'
                                ? lang === 'ar' ? 'بانتظار إنستاباي' : 'Pending InstaPay'
                                : u.subscription_status === 'active' && u.subscription_expires_at
                                  ? `${lang === 'ar' ? 'نشط حتى' : 'Active until'} ${new Date(u.subscription_expires_at).toLocaleDateString()}`
                                  : u.trial_ends_at
                                    ? `${lang === 'ar' ? 'تنتهي التجربة' : 'Trial ends'} ${new Date(u.trial_ends_at).toLocaleDateString()}`
                                    : lang === 'ar' ? 'نشط' : 'Active'
                            : lang === 'ar' ? 'نشط' : 'Active'}
                        </td>
                      )}
                      <td className="px-3 py-3 text-end">
                        <div className="flex flex-wrap justify-end gap-2">
                          {canInspectRow && onInspectStaff && (
                            <button
                              type="button"
                              onClick={() => onInspectStaff(u)}
                              className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              {lang === 'ar' ? 'عرض الحساب' : 'View Account'}
                            </button>
                          )}
                          {!readOnly &&
                            canAssignTeachers &&
                            (u.role === 'teacher' || (isOwnerOrAdmin && u.role === 'admin')) &&
                            (isOwnerOrAdmin || u.id === currentUser.id || supervisedStaffIds.has(u.id)) && (
                              <button
                                type="button"
                                onClick={() => openAssignTeacherModal(u.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                {lang === 'ar' ? 'تعيين فصول / طلاب' : 'Assign Classes / Students'}
                              </button>
                            )}
                          {u.id !== currentUser.id && (
                            <button
                              type="button"
                              onClick={() => onOpenInboxWith(u.id)}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              {lang === 'ar' ? 'مراسلة' : 'Message'}
                            </button>
                          )}
                          {!hideSubscriptionUi && !readOnly && isOwner && (u.role === 'teacher' || u.role === 'parent') && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/users/${u.id}/waive`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ waived: !u.subscription_waived }),
                                });
                                onNotify(
                                  u.subscription_waived ? 'Fee waiver revoked.' : 'Fee waived for this account.',
                                  'success',
                                );
                                await onRefresh();
                              }}
                              className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-amber-700 hover:bg-amber-50 cursor-pointer"
                            >
                              {u.subscription_waived
                                ? lang === 'ar' ? 'إلغاء الإعفاء' : 'Revoke Waiver'
                                : lang === 'ar' ? 'إعفاء الرسوم' : 'Waive Fee'}
                            </button>
                          )}
                          {!readOnly && (canManageRow || (isOwnerOrAdmin && u.role === 'parent')) && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/users/${u.id}`, { method: 'DELETE' });
                                onNotify(
                                  lang === 'ar'
                                    ? 'تم حذف الحساب ومسح بيانات دخوله وتقييدها حتى إعادة التفعيل بواسطة المالك.'
                                    : 'Account removed and credentials erased & restricted until Owner re-establishes access.',
                                  'info',
                                );
                                await onRefresh();
                              }}
                              className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              {lang === 'ar' ? 'إزالة وتقييد' : 'Remove'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CollapsibleSection>

        {/* Owner Removed & Restricted Users Registry */}
        {isOwner && !readOnly && restrictedAccounts.length > 0 && (
          <CollapsibleSection
            title={
              lang === 'ar'
                ? 'المستخدمون المحذوفون والمقيدون'
                : 'Removed & Restricted Credentials'
            }
            meta={String(restrictedAccounts.length)}
            subtitle={
              lang === 'ar'
                ? 'بيانات الدخول الممسوحة والممنوعة حتى يعيد المالك تأسيس دخول جديد.'
                : 'Erased credentials blocked from sign-in until re-established by the Owner.'
            }
            icon={<Lock className="h-4 w-4" />}
            tone="rose"
            compact
            defaultOpen={false}
          >
            <div className="overflow-x-auto rounded-lg border border-rose-200 bg-white">
              <table className="w-full min-w-[680px] text-start text-xs">
                <thead className="bg-rose-50 text-rose-900 font-bold">
                  <tr>
                    <th className="px-3 py-2">{lang === 'ar' ? 'الاسم' : 'Name'}</th>
                    <th className="px-3 py-2">{lang === 'ar' ? 'الدور والمدرسة' : 'Role & School'}</th>
                    <th className="px-3 py-2">{lang === 'ar' ? 'حُذف بواسطة' : 'Removed By'}</th>
                    <th className="px-3 py-2">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                    <th className="px-3 py-2 text-end">{lang === 'ar' ? 'إجراء المالك' : 'Owner Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rose-100">
                  {restrictedAccounts.map((rec) => (
                    <tr key={rec.id}>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">{rec.full_name}</td>
                      <td className="px-3 py-2.5 text-slate-600">
                        {rec.role}
                        {rec.school_name ? ` · ${rec.school_name}` : ''}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        {rec.removed_by_name} ({new Date(rec.removed_at).toLocaleDateString()})
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-md px-2 py-0.5 font-bold ${
                            rec.status === 'reestablished'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {rec.status === 'reestablished'
                            ? lang === 'ar' ? 'تمت إعادة التفعيل' : 'Re-established'
                            : lang === 'ar' ? 'مقيد وممسوح' : 'Restricted'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-end space-x-2 whitespace-nowrap">
                        {rec.status === 'restricted' && (
                          <button
                            type="button"
                            onClick={() => openReestablishModal(rec)}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 font-semibold text-white hover:bg-teal-700 cursor-pointer"
                          >
                            <KeyRound className="h-3 w-3" />
                            {lang === 'ar' ? 'إعادة تأسيس الدخول' : 'Re-establish Login'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/owner/restricted-users/${rec.id}`, { method: 'DELETE' });
                            onNotify(lang === 'ar' ? 'تم مسح السجل.' : 'Record cleared.', 'info');
                            await onRefresh();
                          }}
                          className="rounded-lg border border-slate-200 px-2 py-1 font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          {lang === 'ar' ? 'إغلاق السجل' : 'Dismiss'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CollapsibleSection>
        )}

        {/* Teacher Login Cards PDF Modal */}
        {teacherCardsModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
            onClick={() => !generatingTeacherCardsPdf && setTeacherCardsModalOpen(false)}
          >
            <div
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0F2942] to-[#0D9488] text-amber-300">
                    <QrCode className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900">
                      {lang === 'ar' ? 'إنشاء بطاقات دخول المعلمين PDF' : 'Generate Teacher Login Cards PDF'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {lang === 'ar'
                        ? 'تتضمن كل بطاقة: اسم المعلم، الوظيفة، المواد، البريد، كلمة المرور ورمز QR.'
                        : 'Each card includes Teacher Name, Role/Title, Subjects, Email/Username, Password & QR code.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={generatingTeacherCardsPdf}
                  onClick={() => setTeacherCardsModalOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {(() => {
                const targetStaff = staffMembers;
                const missingPwStaff = targetStaff.filter((u) => !sessionTeacherPasswords[u.id]);
                const handleGenerateRosterTeacherCardsPdf = async () => {
                  if (targetStaff.length === 0) return;
                  setGeneratingTeacherCardsPdf(true);
                  try {
                    const activePwMap: Record<string, string> = { ...sessionTeacherPasswords };
                    const resolvedEmails: Record<string, string> = {};
                    if (teacherCardsResetMissingPasswords && missingPwStaff.length > 0 && !readOnly) {
                      const resetRes = await apiRequest<{
                        credentials: Array<{ user_id: string; email: string; password: string }>;
                      }>('/api/users/bulk-reset-teacher-passwords', {
                        method: 'POST',
                        body: JSON.stringify({ teacher_ids: missingPwStaff.map((s) => s.id) }),
                      });
                      (resetRes.credentials || []).forEach((item) => {
                        activePwMap[item.user_id] = item.password;
                        resolvedEmails[item.user_id] = item.email;
                      });
                      setSessionTeacherPasswords((prev) => ({ ...prev, ...activePwMap }));
                      await onRefresh();
                    }
                    const cardsPayload: StudentLoginCardItem[] = targetStaff.map((t) => ({
                      full_name: t.full_name,
                      role: t.role === 'admin' ? 'admin' : 'teacher',
                      staff_title: t.staff_title || getHierarchyLabel(t, departments, subjects),
                      subjects_label:
                        (t.subject_ids || [])
                          .map((sid) => subjects.find((sub) => sub.id === sid)?.name || '')
                          .filter(Boolean)
                          .join(', ') || undefined,
                      username: resolvedEmails[t.id] || t.email || t.username || '',
                      password: activePwMap[t.id] || '',
                    }));
                    const branding = getCardsBranding();
                    const platformUrl =
                      (cardsPdfPlatformUrl || (typeof window !== 'undefined' ? window.location.origin : '')).trim() ||
                      'https://campfire.education';
                    await generateStudentCardsPdf({
                      cardRole: 'teacher',
                      cards: cardsPayload,
                      platformUrl,
                      schoolName: branding.schoolName,
                      schoolLogoUrl: branding.schoolLogoUrl,
                      schoolBackgroundUrl: branding.schoolBackgroundUrl,
                      schoolThemePrimary: branding.schoolThemePrimary,
                      schoolThemeSecondary: branding.schoolThemeSecondary,
                      schoolThemeAccent: branding.schoolThemeAccent,
                      lang,
                      filename: `teacher-login-cards-${new Date().toISOString().slice(0, 10)}.pdf`,
                    });
                    onNotify(
                      lang === 'ar'
                        ? `تم تحميل بطاقات ${cardsPayload.length} معلم بصيغة PDF.`
                        : `Downloaded Teacher Login Cards PDF (${cardsPayload.length}).`,
                      'success',
                    );
                    setTeacherCardsModalOpen(false);
                  } catch (err: any) {
                    onNotify(err?.message || 'Could not generate teacher cards PDF.', 'error');
                  } finally {
                    setGeneratingTeacherCardsPdf(false);
                  }
                };
                return (
                  <>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                      <div className="flex justify-between">
                        <span>{lang === 'ar' ? 'المعلمون المشمولون:' : 'Teachers & Admin included:'}</span>
                        <span className="font-bold">{targetStaff.length}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{lang === 'ar' ? 'تحتاج إعادة تعيين كلمة مرور للطباعة:' : 'Encrypted (hidden) passwords:'}</span>
                        <span className="font-bold text-amber-700">{missingPwStaff.length}</span>
                      </div>
                    </div>
                    {missingPwStaff.length > 0 && !readOnly && (
                      <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={teacherCardsResetMissingPasswords}
                          onChange={(e) => setTeacherCardsResetMissingPasswords(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-amber-400 text-teal-700 cursor-pointer shrink-0"
                        />
                        <span className="text-xs text-amber-950 break-words">
                          {lang === 'ar'
                            ? `تعيين كلمات مرور جديدة تلقائياً للـ ${missingPwStaff.length} معلم لطباعتها على البطاقات`
                            : `Generate fresh printable passwords for the ${missingPwStaff.length} staff member(s) with hidden passwords`}
                        </span>
                      </label>
                    )}
                    <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        disabled={generatingTeacherCardsPdf}
                        onClick={() => setTeacherCardsModalOpen(false)}
                        className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        disabled={generatingTeacherCardsPdf || targetStaff.length === 0}
                        onClick={() => void handleGenerateRosterTeacherCardsPdf()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0F2942] to-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {generatingTeacherCardsPdf
                          ? lang === 'ar' ? 'جارٍ الإنشاء…' : 'Generating…'
                          : lang === 'ar' ? `تحميل بطاقات المعلمين (${targetStaff.length})` : `Download Teacher Cards (${targetStaff.length})`}
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {/* Owner Re-establish Restricted Credentials Modal */}
        {reestablishTarget && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
            onClick={() => !savingReestablish && setReestablishTarget(null)}
          >
            <form
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
              onSubmit={handleReestablishRestrictedUser}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'ar' ? 'إعادة تأسيس بيانات الدخول' : 'Re-establish Restricted Credentials'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {reestablishTarget.full_name} ({reestablishTarget.role})
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingReestablish}
                  onClick={() => setReestablishTarget(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {reestablishTarget.role === 'student' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'اسم المستخدم الجديد للطالب' : 'New Student Username'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    required
                    value={reestablishUsername}
                    onChange={(e) => setReestablishUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.@-]/g, ''))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'البريد الإلكتروني الجديد للدخول' : 'New Login Email'}
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    required
                    value={reestablishEmail}
                    onChange={(e) => setReestablishEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'كلمة المرور الجديدة (6 أحرف على الأقل)' : 'New Password (min 6 chars)'}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  value={reestablishPassword}
                  onChange={(e) => setReestablishPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              {schools.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'المدرسة' : 'School'}
                  </label>
                  <select
                    value={reestablishSchoolId}
                    onChange={(e) => setReestablishSchoolId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">{lang === 'ar' ? 'بدون مدرسة محددة' : 'Platform / Unassigned'}</option>
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={savingReestablish}
                  onClick={() => setReestablishTarget(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingReestablish}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {savingReestablish
                    ? lang === 'ar' ? 'جارٍ التفعيل…' : 'Restoring…'
                    : lang === 'ar' ? 'إعادة تأسيس الدخول' : 'Restore Access'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  if (tab === 'questions') {
    const allowedSubjectIds = new Set(editableSubjects.map((s) => s.id));
    const editableTopics = topics.filter((t) => allowedSubjectIds.has(t.subject_id));
    const canAttachAudio =
      isOwnerOrAdmin ||
      editableSubjects.some(
        (s) =>
          s.id === 'sub-english' ||
          s.id === 'sub-arabic' ||
          /\b(?:english|esl|ela|literacy|listening|phonics|arabic)\b|عرب/i.test(s.name),
      );
    const activeSubjectObj = editableSubjects.find((s) => s.id === activeSubjectId) || null;
    const subjectTopics = topics.filter((t) => t.subject_id === activeSubjectId);

    const teacherContributors = Array.from(
      new Map(
        questions
          .filter((q) => {
            const cRole = q.created_by_role || users.find((u) => u.id === q.created_by)?.role;
            return Boolean(q.created_by && cRole === 'teacher');
          })
          .map((q) => [
            q.created_by!,
            {
              id: q.created_by!,
              name: q.created_by_name || users.find((u) => u.id === q.created_by)?.full_name || 'Teacher',
              schoolName:
                q.created_by_school_name ||
                schools.find((s) => s.id === (q.created_by_school_id || users.find((u) => u.id === q.created_by)?.school_id))?.name ||
                '',
            },
          ]),
      ).values(),
    ).sort((a, b) => a.name.localeCompare(b.name));

    const filteredQs = questions.filter((q) => {
      if (qFilterTopic !== 'all' && q.topic_id !== qFilterTopic) return false;
      if (qFilterSubject !== 'all') {
        const t = topics.find((x) => x.id === q.topic_id);
        if (!t || t.subject_id !== qFilterSubject) return false;
      }
      const creatorUser = q.created_by ? users.find((u) => u.id === q.created_by) : undefined;
      const creatorRole = q.created_by_role || creatorUser?.role;
      const creatorSchoolId = q.created_by_school_id ?? creatorUser?.school_id ?? null;
      if (qFilterOrigin === 'teachers' && creatorRole !== 'teacher') return false;
      if (qFilterOrigin === 'shared_to_me' && !q.shared_by_owner) return false;
      if (qFilterOrigin === 'owner' && creatorRole !== 'owner') return false;
      if (qFilterOrigin === 'mine' && q.created_by !== currentUser.id) return false;
      if (isOwner && qFilterSchool !== 'all' && creatorSchoolId !== qFilterSchool) return false;
      if (isOwner && qFilterTeacher !== 'all' && q.created_by !== qFilterTeacher) return false;
      if (qSearchQuery.trim()) {
        const needle = qSearchQuery.trim().toLowerCase();
        const t = topics.find((x) => x.id === q.topic_id);
        const s = t ? subjects.find((sub) => sub.id === t.subject_id) : undefined;
        const haystack = [
          q.title,
          q.created_by_name || '',
          q.created_by_school_name || '',
          t?.name || q.topic_name || '',
          s?.name || q.subject_name || '',
          ...(q.standards || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });

    const filteredIdSet = new Set(filteredQs.map((q) => q.id));
    const selectedVisibleCount = selectedQuestionIds.filter((id) => filteredIdSet.has(id)).length;
    const allVisibleSelected = filteredQs.length > 0 && selectedVisibleCount === filteredQs.length;
    const teacherBankCount = questions.filter((q) => {
      const cRole = q.created_by_role || users.find((u) => u.id === q.created_by)?.role;
      return cRole === 'teacher';
    }).length;
    const sharedToMeCount = questions.filter((q) => Boolean(q.shared_by_owner)).length;

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {isOwner
              ? lang === 'ar'
                ? 'المواد وبنك أسئلة المعلمين والبنك العام'
                : 'Subjects, Teacher Question Bank & Global Bank'
              : lang === 'ar'
                ? 'المواد والدروس وبنك الأسئلة'
                : 'Subjects, Topics & Question Bank'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {isOwner
              ? lang === 'ar'
                ? 'إدارة المواد والدروس، وتصفح الأسئلة المرفوعة من المعلمين مع اسم المؤلف، وإرسال الأسئلة أو إسنادها جماعياً.'
                : 'Manage subjects and topics, browse every question uploaded by teachers across all schools with full author attribution, send questions to other teachers, or bulk-assign multiple questions.'
              : isOwnerOrAdmin
                ? lang === 'ar'
                  ? 'أضف أو أزل المواد الدراسية، وقسّم كل مادة إلى دروس، وأسند المعلمين والأسئلة التدريبية.'
                  : 'Add or remove school subjects, divide each subject into topics, assign subject teachers, and bulk-assign visual practice questions.'
                : lang === 'ar'
                  ? 'قسّم موادك إلى دروس منظمة، وانشر أسئلة تفاعلية وأسندها لطلابك.'
                  : 'Divide your assigned subjects into organized topics, publish visual practice questions, and assign one or multiple questions at once.'}
          </p>
        </div>

        {currentUser.role === 'teacher' && editableSubjects.length === 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            {lang === 'ar' ? (
              <>
                <strong>لم يتم إسناد مادة بعد.</strong> يصل المعلم فقط للمواد المسندة إليه. اطلب من مدير المدرسة أو المالك إسناد مادتك.
              </>
            ) : (
              <>
                <strong>No subject assigned yet.</strong> Teachers only have access to their assigned subject. Ask your School Admin or Platform Owner to assign your subject in <em>Leadership &amp; Staff</em> or <em>Classes &amp; Roster</em>.
              </>
            )}
          </div>
        )}

        {/* Row 1: Subjects Manager + Divide Subject into Topics */}
        <CollapsibleSection
          title={lang === 'ar' ? 'إدارة المواد وتقسيم الدروس' : 'Manage Subjects & Divide Topics'}
          meta={`${(isOwnerOrAdmin ? subjects : editableSubjects).length} ${lang === 'ar' ? 'مواد' : 'subjects'} · ${topics.length} ${lang === 'ar' ? 'دروس' : 'topics'}`}
          subtitle={
            lang === 'ar'
              ? 'افتح هذا القسم لإضافة أو تعديل المواد الدراسية وتقسيمها إلى دروس.'
              : 'Expand to add or edit subjects and organize their curriculum topics.'
          }
          icon={<BookOpen className="h-4 w-4" />}
          tone="teal"
          compact
          defaultOpen={false}
        >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Subjects Panel */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/40 p-4 sm:p-5 min-w-0 lg:col-span-5">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {isOwnerOrAdmin
                  ? lang === 'ar'
                    ? `المواد الدراسية (${subjects.length})`
                    : `School Subjects (${subjects.length})`
                  : lang === 'ar'
                    ? `موادي المسندة (${editableSubjects.length})`
                    : `My Assigned Subjects (${editableSubjects.length})`}
              </h3>
              <p className="text-xs text-slate-500">
                {isOwnerOrAdmin
                  ? lang === 'ar'
                    ? 'أضف مواد دراسية أو اضغط على أي مادة لتقسيمها إلى دروس.'
                    : 'Add subjects beyond Mathematics (Science, English, History, Computing, etc.) or click a subject to divide it into topics.'
                  : lang === 'ar'
                    ? 'اختر إحدى موادك المسندة لعرض أو تقسيم دروسها.'
                    : 'Select one of your assigned subjects to view or divide its topics.'}
              </p>
            </div>

            {isOwnerOrAdmin && canAdd && (
              <form onSubmit={handleCreateSubject} className="space-y-2.5 border-b border-slate-200 pb-4">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <input
                    type="text"
                    required
                    placeholder={lang === 'ar' ? 'اسم المادة (مثال: الأحياء، التاريخ)' : 'Subject name (e.g. Biology, History)'}
                    value={subName}
                    onChange={(e) => setSubName(e.target.value)}
                    className="sm:col-span-3 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    placeholder={lang === 'ar' ? 'أيقونة' : 'Icon'}
                    value={subIcon}
                    onChange={(e) => setSubIcon(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2 py-2 text-center text-sm"
                  />
                </div>
                <input
                  type="text"
                  placeholder={lang === 'ar' ? 'وصف مختصر (اختياري)' : 'Short description (optional)'}
                  value={subDesc}
                  onChange={(e) => setSubDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={creatingSubject}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {creatingSubject
                    ? lang === 'ar' ? 'جاري الإضافة…' : 'Adding…'
                    : lang === 'ar' ? 'إضافة مادة' : 'Add Subject'}
                </button>
              </form>
            )}

            <div className="max-h-72 space-y-2 overflow-y-auto">
              {(isOwnerOrAdmin ? subjects : editableSubjects).length === 0 ? (
                <p className="text-xs text-slate-500">
                  {lang === 'ar' ? 'لا توجد مواد مسندة لحسابك بعد.' : 'No subjects assigned to your account yet.'}
                </p>
              ) : (
                (isOwnerOrAdmin ? subjects : editableSubjects).map((sub) => {
                  const count = topics.filter((t) => t.subject_id === sub.id).length;
                  const canEditSub = allowedSubjectIds.has(sub.id);
                  const selected = activeSubjectId === sub.id;
                  return (
                    <div
                      key={sub.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                        selected ? 'border-teal-500 bg-teal-50/70' : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!canEditSub}
                        onClick={() => setSelectedSubjectId(sub.id)}
                        className="flex-1 min-w-0 text-start cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <span className="font-bold text-slate-900">
                          {sub.icon} {sub.name}
                        </span>
                        <span className="ms-2 text-slate-500 tabular-nums">
                          · {count} {lang === 'ar' ? 'دروس' : 'topics'}
                        </span>
                        {sub.description && <p className="mt-0.5 text-[11px] text-slate-500 truncate">{sub.description}</p>}
                      </button>
                      {isOwnerOrAdmin && !readOnly && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiRequest(`/api/subjects/${sub.id}`, { method: 'DELETE' });
                              onNotify(
                                lang === 'ar' ? `تمت إزالة المادة "${sub.name}".` : `Removed subject "${sub.name}".`,
                                'info',
                              );
                              await onRefresh();
                            } catch (err: any) {
                              onNotify(err.message, 'error');
                            }
                          }}
                          className="shrink-0 font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'حذف' : 'Remove'}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Divide Subject into Topics Panel */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {lang === 'ar' ? 'تقسيم المادة إلى دروس' : 'Divide Subject into Topics'}
                </h3>
                <p className="text-xs text-slate-500">
                  {activeSubjectObj
                    ? lang === 'ar'
                      ? `تنظيم الدروس داخل ${activeSubjectObj.icon} ${activeSubjectObj.name}`
                      : `Organizing topics inside ${activeSubjectObj.icon} ${activeSubjectObj.name}`
                    : lang === 'ar'
                      ? 'اختر مادة لإضافة أو حذف الدروس.'
                      : 'Select a subject to add or remove topics.'}
                </p>
              </div>
              <select
                value={activeSubjectId}
                onChange={(e) => setSelectedSubjectId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold"
              >
                {editableSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.icon} {s.name}
                  </option>
                ))}
              </select>
            </div>

            {canAdd && (
              <form onSubmit={handleCreateTopic} className="space-y-2.5 border-b border-slate-200 pb-4">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <input
                    type="text"
                    required
                    placeholder={
                      activeSubjectObj
                        ? lang === 'ar'
                          ? `درس جديد في ${activeSubjectObj.name}…`
                          : `New topic in ${activeSubjectObj.name}…`
                        : lang === 'ar'
                          ? 'اسم الدرس'
                          : 'Topic name'
                    }
                    value={topicName}
                    onChange={(e) => setTopicName(e.target.value)}
                    className="sm:col-span-3 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    value={topicIcon}
                    onChange={(e) => setTopicIcon(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2 py-2 text-center text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    placeholder={lang === 'ar' ? 'المرحلة الدراسية (مثال: الصفوف 4–6)' : 'Stage group (e.g. Primary Stages 4–6)'}
                    value={topicStage}
                    onChange={(e) => setTopicStage(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    placeholder={lang === 'ar' ? 'وصف الدرس' : 'Topic description'}
                    value={topicDesc}
                    onChange={(e) => setTopicDesc(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!activeSubjectId || creatingTopic}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {creatingTopic
                    ? lang === 'ar' ? 'جاري الإضافة…' : 'Adding…'
                    : lang === 'ar'
                      ? `إضافة درس إلى ${activeSubjectObj?.name || 'المادة'}`
                      : `Add Topic to ${activeSubjectObj?.name || 'Subject'}`}
                </button>
              </form>
            )}

            <div className="max-h-80 space-y-2 overflow-y-auto">
              {subjectTopics.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {lang === 'ar'
                    ? `لا توجد دروس داخل ${activeSubjectObj?.name || 'هذه المادة'} بعد.`
                    : `No topics inside ${activeSubjectObj?.name || 'this subject'} yet.`}
                </p>
              ) : (
                subjectTopics.map((t) =>
                  editingTopicId === t.id && !readOnly ? (
                    <div key={t.id} className="rounded-lg border border-teal-300 bg-teal-50/50 p-3 space-y-2 text-xs">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                        <input
                          type="text"
                          value={editTopicName}
                          onChange={(e) => setEditTopicName(e.target.value)}
                          placeholder={lang === 'ar' ? 'اسم الدرس' : 'Topic name'}
                          className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                        />
                        <input
                          type="text"
                          value={editTopicIcon}
                          onChange={(e) => setEditTopicIcon(e.target.value)}
                          placeholder={lang === 'ar' ? 'أيقونة' : 'Icon'}
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={editTopicStage}
                          onChange={(e) => setEditTopicStage(e.target.value)}
                          placeholder={lang === 'ar' ? 'المرحلة الدراسية' : 'Stage group'}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          value={editTopicDesc}
                          onChange={(e) => setEditTopicDesc(e.target.value)}
                          placeholder={lang === 'ar' ? 'الوصف' : 'Description'}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingTopicId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 cursor-pointer"
                        >
                          {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          disabled={savingTopicEdit}
                          onClick={() => handleSaveTopicEdit(t.id)}
                          className="rounded-lg bg-teal-600 px-3 py-1 font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                        >
                          {savingTopicEdit
                            ? lang === 'ar' ? 'جاري الحفظ…' : 'Saving…'
                            : lang === 'ar' ? 'حفظ الدرس' : 'Save Topic'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          {t.icon} {t.name}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {t.stage_group}
                          {t.description ? ` · ${t.description}` : ''}
                        </p>
                      </div>
                      {!readOnly && (
                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditTopic(t)}
                            className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" /> {lang === 'ar' ? 'تعديل' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/topics/${t.id}`, { method: 'DELETE' });
                                onNotify(
                                  lang === 'ar' ? `تمت إزالة الدرس "${t.name}".` : `Removed topic "${t.name}".`,
                                  'info',
                                );
                                await onRefresh();
                              } catch (err: any) {
                                onNotify(err.message, 'error');
                              }
                            }}
                            className="font-semibold text-rose-600 hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'حذف' : 'Remove'}
                          </button>
                        </div>
                      )}
                    </div>
                  ),
                )
              )}
            </div>
          </div>
        </div>
        </CollapsibleSection>

        {/* Row 2: Publish Visual Question (Single or Batch) */}
        {canAdd && (
          <CollapsibleSection
            title={
              lang === 'ar'
                ? 'نشر سؤال جديد أو رفع دفعة أسئلة'
                : 'Publish Question (Single or Batch Upload)'
            }
            subtitle={
              lang === 'ar'
                ? 'افتح هذا القسم لإنشاء سؤال فردي أو رفع عدة أسئلة بالصور دفعة واحدة.'
                : 'Expand to publish a single question or batch-upload multiple question images.'
            }
            icon={<Plus className="h-4 w-4" />}
            tone="indigo"
            compact
            defaultOpen={false}
          >
            {qPublishMode === 'batch' && (
              <div className="min-w-0 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 break-words">
                    {lang === 'ar'
                      ? 'رفع الأسئلة دفعة واحدة (صور متعددة + خانات إجابة / اختيار من متعدد)'
                      : 'Batch Upload Questions (Multiple Pictures + Answer Slots / MCQ)'}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 break-words">
                    {lang === 'ar'
                      ? 'اختر عدة صور للأسئلة دفعة واحدة، ثم اكتب الإجابة أسفل كل صورة بعدد الخانات المطلوب أو حوّل أي بطاقة إلى اختيار من متعدد.'
                      : 'Select multiple question pictures at once, then write each answer underneath in as many slots as you need or switch any card to Multiple Choice (MCQ).'}
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setQPublishMode('single')}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    {lang === 'ar' ? 'سؤال واحد' : 'Single Question'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setQPublishMode('batch')}
                    className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 shadow-sm cursor-pointer"
                  >
                    {lang === 'ar' ? `رفع دفعة (${batchItems.length})` : `Batch Upload (${batchItems.length})`}
                  </button>
                </div>
              </div>

              {/* Shared Batch Defaults & Multi-File Picker */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-800 uppercase tracking-wide break-words">
                    {lang === 'ar'
                      ? '1. الإعدادات الافتراضية المشتركة للدفعة (تُطبَّق على الصور المضافة حديثًا)'
                      : '1. Shared Batch Defaults (applied to newly added pictures)'}
                  </p>
                  {batchItems.length > 0 && (
                    <button
                      type="button"
                      onClick={applyDefaultsToBatch}
                      className="rounded-lg border border-teal-300 bg-white px-3 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-50 cursor-pointer"
                    >
                      {lang === 'ar'
                        ? `تطبيق الإعدادات على كل البطاقات (${batchItems.length})`
                        : `Apply Defaults to All ${batchItems.length} Card(s)`}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <select
                    value={editableTopics.some((t) => t.id === qTopicId) ? qTopicId : editableTopics[0]?.id || ''}
                    onChange={(e) => setQTopicId(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    {editableTopics.map((t) => {
                      const subName = subjects.find((s) => s.id === t.subject_id)?.name;
                      return (
                        <option key={t.id} value={t.id}>
                          {subName ? `${subName} — ${t.name}` : t.name}
                        </option>
                      );
                    })}
                  </select>
                  <select
                    value={qStage}
                    onChange={(e) => setQStage(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={`Primary Stage ${n}`}>
                        Primary Stage {n}
                      </option>
                    ))}
                    {[7, 8, 9].map((n) => (
                      <option key={n} value={`Lower Secondary Stage ${n}`}>
                        Lower Secondary Stage {n}
                      </option>
                    ))}
                  </select>
                  <select
                    value={qTargetYearGroup}
                    onChange={(e) => setQTargetYearGroup(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="">{lang === 'ar' ? 'كل الصفوف الدراسية' : 'All Year Groups'}</option>
                    {yearGroupOptions.map((yg) => (
                      <option key={yg} value={yg}>
                        {lang === 'ar' ? `${yg} فقط` : `Only ${yg}`}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={qPoints}
                    onChange={(e) => setQPoints(Number(e.target.value))}
                    placeholder={lang === 'ar' ? 'النقاط' : 'Points'}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  />
                  <input
                    type="text"
                    placeholder={lang === 'ar' ? 'المعايير الافتراضية (اختياري)' : 'Default Standards (optional)'}
                    value={qStandardsRaw}
                    onChange={(e) => setQStandardsRaw(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 rounded-xl border-2 border-dashed border-teal-400 bg-white px-4 py-2.5 text-xs font-bold text-teal-800 hover:bg-teal-50 cursor-pointer">
                    <Upload className="h-4 w-4 text-teal-600 shrink-0" />
                    <span>{lang === 'ar' ? 'اختر الصور (دفعة — حتى 25)' : 'Select Pictures (Batch — up to 25)'}</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      onChange={(e) => {
                        handleBatchAddFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setBatchItems((prev) =>
                        prev.length >= 25 ? prev : [...prev, makeBatchItemFromFile(null, prev.length)],
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {lang === 'ar' ? 'إضافة بطاقة بدون صورة' : 'Add Card Without Image'}
                  </button>
                  {batchItems.length > 0 && (
                    <button
                      type="button"
                      onClick={clearBatchItems}
                      className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer ms-auto"
                    >
                      {lang === 'ar' ? `مسح الدفعة (${batchItems.length})` : `Clear Batch (${batchItems.length})`}
                    </button>
                  )}
                </div>
              </div>

              {/* Per-Picture Answer Editor Cards */}
              {batchItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 p-8 text-center">
                  <p className="text-sm font-semibold text-slate-700">
                    {lang === 'ar' ? 'لم يتم اختيار أي صور بعد.' : 'No pictures selected yet.'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 break-words">
                    {lang === 'ar'
                      ? 'اضغط على «اختر الصور» أعلاه لتحميل صور الأسئلة. أسفل كل صورة يمكنك إدخال خانات إجابة أو خيارات متعدد أو شرح للذكاء الاصطناعي.'
                      : 'Click "Select Pictures (Batch — up to 25)" above to load your question diagrams. Under every picture you can enter any number of answer slots, Multiple Choice (MCQ) options, or AI explanations.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {batchItems.map((item, idx) => {
                    const updateItem = (patch: Partial<BatchDraftItem>) => {
                      setBatchItems((prev) =>
                        prev.map((x) => (x.localId === item.localId ? { ...x, ...patch } : x)),
                      );
                    };
                    const allowAudio =
                      isOwnerOrAdmin ||
                      subjects.some(
                        (s) =>
                          s.id === 'sub-english' ||
                          s.id === 'sub-arabic' ||
                          /\b(?:english|esl|ela|literacy|listening|phonics|arabic)\b|عرب/i.test(s.name),
                      );
                    return (
                      <div
                        key={item.localId}
                        className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-teal-800 uppercase tracking-wide">
                            {lang === 'ar' ? `السؤال #${idx + 1}` : `Question #${idx + 1}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeBatchItem(item.localId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" /> {lang === 'ar' ? 'إزالة' : 'Remove'}
                          </button>
                        </div>

                        {item.previewUrl ? (
                          <div className="space-y-1.5">
                            <img
                              src={item.previewUrl}
                              alt={item.title || `Question ${idx + 1}`}
                              onClick={() => onOpenZoom(item.previewUrl!)}
                              className="h-44 w-full cursor-zoom-in rounded-lg border border-slate-200 bg-slate-50 object-contain"
                            />
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenMeasure(
                                    item.previewUrl!,
                                    'protractor',
                                    item.widthCm ? Number(item.widthCm) : null,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-800 cursor-pointer"
                              >
                                <Compass className="h-3 w-3" /> {lang === 'ar' ? 'منقلة' : 'Protractor'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenMeasure(
                                    item.previewUrl!,
                                    'ruler',
                                    item.widthCm ? Number(item.widthCm) : null,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 cursor-pointer"
                              >
                                <Ruler className="h-3 w-3" /> {lang === 'ar' ? 'مسطرة' : 'Ruler'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-600">
                            <label className="font-semibold text-slate-700 block mb-1">
                              {lang === 'ar' ? 'إرفاق صورة توضيحية (اختياري)' : 'Attach Diagram Image (Optional)'}
                            </label>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const f = e.target.files?.[0] || null;
                                if (!f) return;
                                updateItem({
                                  imageFile: f,
                                  previewUrl: URL.createObjectURL(f),
                                });
                              }}
                              className="w-full text-xs"
                            />
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                          <input
                            type="text"
                            placeholder={lang === 'ar' ? 'عنوان السؤال' : 'Question Title'}
                            value={item.title}
                            onChange={(e) => updateItem({ title: e.target.value })}
                            className="sm:col-span-6 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
                          />
                          <select
                            value={item.topicId}
                            onChange={(e) => updateItem({ topicId: e.target.value })}
                            className="sm:col-span-4 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                          >
                            {editableTopics.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={500}
                            title={lang === 'ar' ? 'النقاط' : 'Points'}
                            value={item.points}
                            onChange={(e) => updateItem({ points: Math.max(1, Number(e.target.value) || 10) })}
                            className="sm:col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-center tabular-nums font-semibold"
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            placeholder={lang === 'ar' ? 'المعايير (مثال: 5.NF.A.1)' : 'Standards (e.g. 5.NF.A.1)'}
                            value={item.standardsRaw}
                            onChange={(e) => updateItem({ standardsRaw: e.target.value })}
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="number"
                            step="0.1"
                            min="0.5"
                            placeholder={lang === 'ar' ? 'عرض المسطرة سم (اختياري)' : 'Ruler cm (optional)'}
                            value={item.widthCm}
                            onChange={(e) => updateItem({ widthCm: e.target.value })}
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                          <select
                            value={item.targetYearGroup}
                            onChange={(e) => updateItem({ targetYearGroup: e.target.value })}
                            className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                          >
                            <option value="">{lang === 'ar' ? 'كل الصفوف الدراسية' : 'All Year Groups'}</option>
                            {yearGroupOptions.map((yg) => (
                              <option key={yg} value={yg}>
                                {yg}
                              </option>
                            ))}
                          </select>
                        </div>

                        {allowAudio && (
                          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-teal-200 bg-teal-50/40 px-2.5 py-1.5 text-[11px]">
                            <Headphones className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                            <span className="font-semibold text-teal-900">{lang === 'ar' ? 'صوت:' : 'Audio:'}</span>
                            <input
                              type="file"
                              accept="audio/*,.mp3,.wav,.m4a,.ogg"
                              onChange={(e) => updateItem({ audioFile: e.target.files?.[0] || null })}
                              className="flex-1 min-w-0 text-[11px]"
                            />
                          </div>
                        )}

                        {/* Per-Card Answer Mode Switcher */}
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-700">
                              {lang === 'ar' ? 'نوع الإجابة' : 'Answer Type'}
                            </span>
                            <div className="flex flex-wrap gap-1">
                              {(
                                [
                                  { id: 'short', label: lang === 'ar' ? 'خانات إجابة' : 'Answer Slots' },
                                  { id: 'mcq', label: lang === 'ar' ? 'اختيار من متعدد' : 'MCQ' },
                                  { id: 'match', label: lang === 'ar' ? 'توصيل' : 'Match' },
                                  { id: 'explanation', label: lang === 'ar' ? 'شرح (ذكاء اصطناعي)' : 'Explanation (AI)' },
                                ] as const
                              ).map((m) => (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => updateItem({ answerMode: m.id })}
                                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold border cursor-pointer ${
                                    item.answerMode === m.id
                                      ? 'border-blue-600 bg-blue-600 text-white'
                                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  {m.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {item.answerMode === 'short' && (
                            <div className="space-y-2.5">
                              {item.shortSlots.map((slot, sIdx) => (
                                <div
                                  key={sIdx}
                                  className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-2"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-slate-700">
                                      {lang === 'ar' ? `الخانة ${sIdx + 1}` : `Slot ${sIdx + 1}`}
                                    </span>
                                    {item.shortSlots.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateItem({
                                            shortSlots: item.shortSlots.filter((_, k) => k !== sIdx),
                                          })
                                        }
                                        className="text-[11px] font-semibold text-rose-600 hover:underline px-1 cursor-pointer"
                                      >
                                        {lang === 'ar' ? 'إزالة' : 'Remove'}
                                      </button>
                                    )}
                                  </div>
                                  <input
                                    type="text"
                                    placeholder={
                                      lang === 'ar'
                                        ? `سؤال للخانة ${sIdx + 1} (اختياري، مثال: أوجد قياس الزاوية س)`
                                        : `Question for Slot ${sIdx + 1} (optional, e.g. Find angle x)`
                                    }
                                    value={slot.prompt}
                                    onChange={(e) => {
                                      const next = [...item.shortSlots];
                                      next[sIdx] = { ...slot, prompt: e.target.value };
                                      updateItem({ shortSlots: next });
                                    }}
                                    className="w-full rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs focus:border-blue-600 focus:bg-white focus:outline-none"
                                  />
                                  <input
                                    type="text"
                                    placeholder={
                                      lang === 'ar'
                                        ? sIdx === 0
                                          ? 'الإجابات المقبولة (مفصولة بفاصلة)'
                                          : `إجابات الخانة ${sIdx + 1} المقبولة (مفصولة بفاصلة)`
                                        : sIdx === 0
                                          ? 'Accepted answer(s) (e.g. 60, 60°, sixty)'
                                          : `Slot ${sIdx + 1} accepted answers (comma-separated)`
                                    }
                                    value={slot.answers}
                                    onChange={(e) => {
                                      const next = [...item.shortSlots];
                                      next[sIdx] = { ...slot, answers: e.target.value };
                                      updateItem({ shortSlots: next });
                                    }}
                                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                                  />
                                  {isTopicMath(item.topicId) && (
                                    <FractionMathButtons
                                      value={slot.answers}
                                      onChange={(nextAns) => {
                                        const next = [...item.shortSlots];
                                        next[sIdx] = { ...slot, answers: nextAns };
                                        updateItem({ shortSlots: next });
                                      }}
                                      commaSeparatedMode
                                      compact
                                    />
                                  )}
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  updateItem({
                                    shortSlots: [...item.shortSlots, { prompt: '', answers: '' }],
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" />{' '}
                                {lang === 'ar' ? `إضافة خانة (${item.shortSlots.length})` : `Add Slot (${item.shortSlots.length})`}
                              </button>
                            </div>
                          )}

                          {item.answerMode === 'mcq' && (
                            <div className="space-y-2">
                              {item.mcqOptions.map((opt, oIdx) => {
                                const isCorrect = item.mcqCorrectIdx === oIdx;
                                return (
                                  <div key={oIdx} className="flex items-center gap-2">
                                    <input
                                      type="radio"
                                      name={`batch-mcq-${item.localId}`}
                                      checked={isCorrect}
                                      onChange={() => updateItem({ mcqCorrectIdx: oIdx })}
                                      className="h-4 w-4 accent-indigo-600 cursor-pointer shrink-0"
                                    />
                                    <span className="w-4 text-[11px] font-bold text-slate-500">
                                      {String.fromCharCode(65 + oIdx)}.
                                    </span>
                                    <input
                                      type="text"
                                      placeholder={
                                        lang === 'ar'
                                          ? `الاختيار ${String.fromCharCode(65 + oIdx)}`
                                          : `Choice ${String.fromCharCode(65 + oIdx)}`
                                      }
                                      value={opt}
                                      onChange={(e) => {
                                        const next = [...item.mcqOptions];
                                        next[oIdx] = e.target.value;
                                        updateItem({ mcqOptions: next });
                                      }}
                                      className={`flex-1 min-w-0 rounded-lg border px-2.5 py-1 text-xs bg-white ${
                                        isCorrect ? 'border-indigo-500 ring-1 ring-indigo-200' : 'border-slate-300'
                                      }`}
                                    />
                                    {item.mcqOptions.length > 2 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextOpts = item.mcqOptions.filter((_, k) => k !== oIdx);
                                          const nextIdx =
                                            item.mcqCorrectIdx === oIdx
                                              ? 0
                                              : item.mcqCorrectIdx > oIdx
                                                ? item.mcqCorrectIdx - 1
                                                : item.mcqCorrectIdx;
                                          updateItem({ mcqOptions: nextOpts, mcqCorrectIdx: nextIdx });
                                        }}
                                        className="text-[11px] font-semibold text-rose-600 hover:underline px-1 cursor-pointer"
                                      >
                                        {lang === 'ar' ? 'إزالة' : 'Remove'}
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                              {item.mcqOptions.length < 8 && (
                                <button
                                  type="button"
                                  onClick={() => updateItem({ mcqOptions: [...item.mcqOptions, ''] })}
                                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" /> {lang === 'ar' ? 'إضافة اختيار' : 'Add Choice'}
                                </button>
                              )}
                            </div>
                          )}

                          {item.answerMode === 'match' && (
                            <MatchPairsEditor
                              compact
                              pairs={item.matchPairs}
                              onChange={(nextPairs) => updateItem({ matchPairs: nextPairs })}
                            />
                          )}

                          {item.answerMode === 'explanation' && (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                placeholder={
                                  lang === 'ar'
                                    ? 'سؤال أو نص لهذه الخانة (اختياري)'
                                    : 'Question / prompt for this explanation slot (optional)'
                                }
                                value={item.explanationPrompt}
                                onChange={(e) => updateItem({ explanationPrompt: e.target.value })}
                                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                              />
                              <textarea
                                rows={2}
                                placeholder={
                                  lang === 'ar'
                                    ? 'الإجابة النموذجية / المعنى المطلوب (يقيّم الذكاء الاصطناعي إجابة الطالب حسب المعنى)'
                                    : 'Model answer / key meaning (AI grades student response for meaning)'
                                }
                                value={item.explanationText}
                                onChange={(e) => updateItem({ explanationText: e.target.value })}
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {batchItems.length > 0 && (
                <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    disabled={publishingBatch || editableTopics.length === 0}
                    onClick={handlePublishBatch}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="h-4 w-4" />
                    {publishingBatch
                      ? lang === 'ar'
                        ? 'جاري رفع الدفعة…'
                        : 'Uploading Batch…'
                      : lang === 'ar'
                        ? `نشر الدفعة (${batchItems.length} ${batchItems.length === 1 ? 'سؤال' : 'أسئلة'})`
                        : `Publish Batch (${batchItems.length} Question${batchItems.length === 1 ? '' : 's'})`}
                  </button>
                </div>
              )}
            </div>
          )}

          {qPublishMode === 'single' && (
          <form
            onSubmit={handlePublishQuestion}
            className="space-y-3 min-w-0"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 break-words">
                  {lang === 'ar' ? 'نشر سؤال تدريبي مرئي' : 'Publish Visual Practice Question'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 break-words">
                  {isOwner
                    ? lang === 'ar'
                      ? 'الأسئلة التي تضيفها تظهر للمعلمين فقط، ويمكنهم تعيينها لجميع الطلاب أو لطلاب محددين.'
                      : 'Questions you add appear for teachers only, who can assign them to all students or selected students.'
                    : isOwnerOrAdmin
                      ? lang === 'ar'
                        ? 'ارفع الأسئلة إلى أي درس في أي مادة. بصفتك مشرفًا يمكنك أيضًا حذف الأسئلة.'
                        : 'Upload questions to any subject topic. As Admin you can also remove questions.'
                      : lang === 'ar'
                        ? 'ارفع الأسئلة داخل موادك المعينة واستخدم المنقلة أو المسطرة لقياس الزوايا والأطوال.'
                        : 'Upload questions inside your assigned subjects and use the Protractor or Ruler to measure angles.'}
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setQPublishMode('single')}
                  className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-900 shadow-sm cursor-pointer"
                >
                  {lang === 'ar' ? 'مفرد' : 'Single'}
                </button>
                <button
                  type="button"
                  onClick={() => setQPublishMode('batch')}
                  className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  {lang === 'ar' ? 'رفع دفعة' : 'Batch Upload'}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <select
                value={editableTopics.some((t) => t.id === qTopicId) ? qTopicId : editableTopics[0]?.id || ''}
                onChange={(e) => setQTopicId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {editableTopics.map((t) => {
                  const subName = subjects.find((s) => s.id === t.subject_id)?.name;
                  return (
                    <option key={t.id} value={t.id}>
                      {subName ? `${subName} — ${t.name}` : t.name}
                    </option>
                  );
                })}
              </select>
              <select
                value={qStage}
                onChange={(e) => setQStage(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={`Primary Stage ${n}`}>
                    Primary Stage {n}
                  </option>
                ))}
                {[7, 8, 9].map((n) => (
                  <option key={n} value={`Lower Secondary Stage ${n}`}>
                    Lower Secondary Stage {n}
                  </option>
                ))}
              </select>
            </div>
            <select
              value={qTargetYearGroup}
              onChange={(e) => setQTargetYearGroup(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">{lang === 'ar' ? 'كل الصفوف الدراسية (بدون تقييد)' : 'All Year Groups (No restriction)'}</option>
              {yearGroupOptions.map((yg) => (
                <option key={yg} value={yg}>
                  {lang === 'ar' ? `${yg} فقط` : `Only ${yg}`}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2 space-y-1">
                <input
                  type="text"
                  required
                  placeholder={lang === 'ar' ? 'عنوان السؤال' : 'Question Title'}
                  value={qTitle}
                  onChange={(e) => setQTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {isTopicMath(qTopicId) && (
                  <FractionMathButtons value={qTitle} onChange={setQTitle} compact />
                )}
              </div>
              <input
                type="number"
                min={1}
                max={500}
                value={qPoints}
                onChange={(e) => setQPoints(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm self-start"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {lang === 'ar' ? 'صورة التمرين / الرسم البياني' : 'Diagram / Worksheet Image'}{' '}
                  {qAudioFile || qAnswerMode !== 'short' ? (lang === 'ar' ? '(اختياري)' : '(Optional)') : ''}
                </label>
                <input
                  type="file"
                  accept="image/*"
                  required={!qAudioFile && qAnswerMode === 'short'}
                  onChange={(e) => setQFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {lang === 'ar' ? 'عرض الصورة بالسنتيمتر (للمسطرة)' : 'Picture width cm (for Ruler)'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.5"
                  placeholder={lang === 'ar' ? 'سم اختياري' : 'Optional cm'}
                  value={qWidthCm}
                  onChange={(e) => setQWidthCm(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            {(isOwnerOrAdmin ||
              subjects.some(
                (s) =>
                  s.id === 'sub-english' ||
                  s.id === 'sub-arabic' ||
                  /\b(?:english|esl|ela|literacy|listening|phonics|arabic)\b|عرب/i.test(s.name),
              )) && (
              <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3 space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-teal-900">
                  <Headphones className="h-3.5 w-3.5 text-teal-700" />
                  {lang === 'ar' ? 'ملف صوتي للاستماع (اختياري — MP3, WAV, M4A, OGG)' : 'Listening Exercise Audio (Optional — MP3, WAV, M4A, OGG)'}
                </label>
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.webm,.opus"
                  onChange={(e) => setQAudioFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-700"
                />
                {qAudioPreviewUrl && (
                  <audio controls preload="metadata" src={qAudioPreviewUrl} className="h-8 w-full" />
                )}
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'أدوات القياس الهندسية' : 'Geometry Measuring Tools'}
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenMeasure(qPreviewUrl || '', 'protractor', qWidthCm ? Number(qWidthCm) : null)
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    {lang === 'ar' ? 'منقلة' : 'Protractor'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenMeasure(qPreviewUrl || '', 'ruler', qWidthCm ? Number(qWidthCm) : null)
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                  >
                    <Ruler className="h-3.5 w-3.5" />
                    {lang === 'ar' ? 'مسطرة' : 'Ruler'}
                  </button>
                </div>
              </div>
              {qPreviewUrl ? (
                <img
                  src={qPreviewUrl}
                  alt={lang === 'ar' ? 'معاينة صورة السؤال' : 'Question diagram preview'}
                  className="h-32 w-full rounded-lg bg-white object-contain border border-slate-200"
                />
              ) : (
                <p className="text-[11px] text-slate-500 break-words">
                  {lang === 'ar'
                    ? 'افتح المنقلة أو المسطرة التفاعلية في أي وقت، أو ارفع صورة أعلاه للقياس عليها مباشرة.'
                    : 'Open the interactive Protractor or Ruler anytime, or upload a diagram image above to measure directly on top of it.'}
                </p>
              )}
            </div>

            <div className="space-y-3 border-t border-slate-200 pt-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'كيف يتم تصحيح إجابات الطلاب؟' : 'How Should Student Answers Be Checked?'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQAnswerMode('short');
                      setAnswerGroups([]);
                    }}
                    className={`rounded-lg border px-3 py-2 text-start text-xs font-semibold transition-colors cursor-pointer ${
                      qAnswerMode === 'short'
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {lang === 'ar' ? 'إجابة قصيرة / رقم' : 'Short Answer / Number'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQAnswerMode('mcq');
                      setAnswerGroups([]);
                    }}
                    className={`rounded-lg border px-3 py-2 text-start text-xs font-semibold transition-colors cursor-pointer ${
                      qAnswerMode === 'mcq'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {lang === 'ar' ? 'اختيار من متعدد' : 'Multiple Choice (MCQ)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQAnswerMode('match');
                      setAnswerGroups([]);
                    }}
                    className={`rounded-lg border px-3 py-2 text-start text-xs font-semibold transition-colors cursor-pointer ${
                      qAnswerMode === 'match'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {lang === 'ar' ? 'توصيل الأزواج' : 'Match Pairs'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQAnswerMode('explanation');
                      setAnswerGroups([]);
                    }}
                    className={`rounded-lg border px-3 py-2 text-start text-xs font-semibold transition-colors cursor-pointer ${
                      qAnswerMode === 'explanation'
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {lang === 'ar' ? 'شرح (تقييم المعنى بالذكاء)' : 'Explanation (AI Meaning)'}
                  </button>
                </div>
              </div>

              {qAnswerMode === 'match' ? (
                <MatchPairsEditor pairs={matchPairs} onChange={setMatchPairs} />
              ) : qAnswerMode === 'mcq' ? (
                <div className="space-y-2.5 rounded-lg border border-indigo-200 bg-indigo-50/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-indigo-950">
                      {lang === 'ar'
                        ? 'الاختيارات (اضغط الدائرة لتحديد الإجابة الصحيحة)'
                        : 'Choices (click the circle to mark the correct answer)'}
                    </label>
                    {mcqOptions.length < 6 && (
                      <button
                        type="button"
                        onClick={() => setMcqOptions((prev) => [...prev, ''])}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        <Plus className="h-3 w-3" /> {lang === 'ar' ? 'إضافة اختيار' : 'Add Choice'}
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {mcqOptions.map((opt, idx) => {
                      const isCorrect = mcqCorrectIdx === idx;
                      return (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name="bank-mcq-correct"
                            checked={isCorrect}
                            onChange={() => setMcqCorrectIdx(idx)}
                            title={lang === 'ar' ? 'تحديد كإجابة صحيحة' : 'Mark as correct option'}
                            className="h-4 w-4 accent-indigo-600 cursor-pointer shrink-0"
                          />
                          <span className="w-5 text-xs font-bold text-slate-500">
                            {String.fromCharCode(65 + idx)}.
                          </span>
                          <input
                            type="text"
                            placeholder={lang === 'ar' ? `الاختيار ${String.fromCharCode(65 + idx)}` : `Choice ${String.fromCharCode(65 + idx)}`}
                            value={opt}
                            onChange={(e) => {
                              const next = [...mcqOptions];
                              next[idx] = e.target.value;
                              setMcqOptions(next);
                            }}
                            className={`flex-1 min-w-0 rounded-lg border px-2.5 py-1.5 text-sm bg-white focus:outline-none ${
                              isCorrect ? 'border-indigo-500 ring-1 ring-indigo-200' : 'border-slate-300'
                            }`}
                          />
                          {mcqOptions.length > 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                setMcqOptions((prev) => prev.filter((_, i) => i !== idx));
                                if (mcqCorrectIdx === idx) {
                                  setMcqCorrectIdx(0);
                                } else if (mcqCorrectIdx > idx) {
                                  setMcqCorrectIdx(mcqCorrectIdx - 1);
                                }
                              }}
                              className="text-xs font-semibold text-rose-600 hover:underline px-1 cursor-pointer"
                            >
                              {lang === 'ar' ? 'إزالة' : 'Remove'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : qAnswerMode === 'explanation' ? (
                <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/50 p-3">
                  <label className="block text-xs font-semibold text-teal-950">
                    {lang === 'ar'
                      ? 'الإجابة النموذجية / المعنى المطلوب (يقبل الذكاء الاصطناعي أي صياغة بنفس المعنى)'
                      : 'Model Answer / Key Meaning (AI accepts any student wording with the same meaning)'}
                  </label>
                  <input
                    type="text"
                    placeholder={
                      lang === 'ar'
                        ? 'سؤال لهذا الجزء (اختياري، مثال: اشرح لماذا ينكسر الضوء)'
                        : 'Question for this explanation part (optional, e.g. Explain why light bends)'
                    }
                    value={explanationPartPrompt}
                    onChange={(e) => setExplanationPartPrompt(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                  <textarea
                    rows={3}
                    placeholder={
                      lang === 'ar'
                        ? 'مثال: تستخدم النباتات طاقة الشمس في البناء الضوئي لتحويل الماء وثاني أكسيد الكربون إلى جلوكوز وأكسجين.'
                        : 'e.g. Plants use sunlight energy in photosynthesis to turn water and carbon dioxide into glucose (sugar) and oxygen.'
                    }
                    value={explanationModelText}
                    onChange={(e) => setExplanationModelText(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                  {answerGroups.map((g, idx) => (
                    <div
                      key={idx}
                      className="space-y-1 rounded-lg border border-teal-200 bg-white px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-teal-900">
                          {lang === 'ar' ? `الجزء ${idx + 1}` : `Part ${idx + 1}`}
                        </strong>
                        <button
                          type="button"
                          onClick={() => setAnswerGroups((prev) => prev.filter((_, i) => i !== idx))}
                          className="font-bold text-rose-600 cursor-pointer"
                        >
                          {lang === 'ar' ? 'إزالة' : 'Remove'}
                        </button>
                      </div>
                      <input
                        type="text"
                        placeholder={lang === 'ar' ? `سؤال للجزء ${idx + 1} (اختياري)` : `Question for Part ${idx + 1} (optional)`}
                        value={g.prompt || ''}
                        onChange={(e) =>
                          setAnswerGroups((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, prompt: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                      <p className="text-slate-700 break-words">{g.values.join(lang === 'ar' ? ' أو ' : ' OR ')}</p>
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-teal-800">
                      {lang === 'ar'
                        ? 'تُحفظ الفواصل — لا يُشترط تطابق الكلمات حرفيًا.'
                        : 'Commas are preserved — students do not need to match your exact words.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const val = explanationModelText.trim();
                        if (!val) return;
                        const p = explanationPartPrompt.trim();
                        setAnswerGroups((prev) => [
                          ...prev,
                          { values: [val], ...(p ? { prompt: p } : {}) },
                        ]);
                        setExplanationPartPrompt('');
                        setExplanationModelText('');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" /> {lang === 'ar' ? 'إضافة جزء آخر' : 'Add Extra Part'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    {lang === 'ar'
                      ? 'خانات الإجابات المقبولة (سؤال اختياري + إجابات مفصولة بفواصل لكل خانة)'
                      : 'Accepted Answer Slots (optional question + comma-separated answers per slot)'}
                  </label>
                  {answerGroups.map((g, idx) => (
                    <div
                      key={idx}
                      className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">
                          {lang === 'ar' ? `الخانة ${idx + 1}` : `Slot ${idx + 1}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAnswerGroups((prev) => prev.filter((_, i) => i !== idx))}
                          className="font-bold text-rose-600 cursor-pointer"
                        >
                          {lang === 'ar' ? 'إزالة' : 'Remove'}
                        </button>
                      </div>
                      <input
                        type="text"
                        placeholder={lang === 'ar' ? `سؤال للخانة ${idx + 1} (اختياري)` : `Question for Slot ${idx + 1} (optional)`}
                        value={g.prompt || ''}
                        onChange={(e) =>
                          setAnswerGroups((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, prompt: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-full rounded border border-slate-200 bg-white px-2.5 py-1 text-xs focus:border-blue-600 focus:outline-none"
                      />
                      <p className="text-slate-700 break-words">
                        <span className="font-semibold text-slate-500">
                          {lang === 'ar' ? 'المقبولة: ' : 'Accepted: '}
                        </span>
                        {g.values.join(', ')}
                      </p>
                    </div>
                  ))}
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                    <input
                      type="text"
                      placeholder={
                        lang === 'ar'
                          ? 'سؤال لهذه الخانة (اختياري، مثال: أوجد قياس الزاوية س)'
                          : 'Question for this slot (optional, e.g. Find angle x)'
                      }
                      value={newGroupPrompt}
                      onChange={(e) => setNewGroupPrompt(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder={lang === 'ar' ? 'الإجابات المقبولة (مثال: 60، 60°، ستون)' : 'Accepted answers (e.g. 60, 60°, sixty)'}
                        value={newGroupRaw}
                        onChange={(e) => setNewGroupRaw(e.target.value)}
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const vals = newGroupRaw
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          if (!vals.length) return;
                          const p = newGroupPrompt.trim();
                          setAnswerGroups((prev) => [
                            ...prev,
                            { values: vals, ...(p ? { prompt: p } : {}) },
                          ]);
                          setNewGroupPrompt('');
                          setNewGroupRaw('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white cursor-pointer shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" /> {lang === 'ar' ? 'إضافة خانة' : 'Add Slot'}
                      </button>
                    </div>
                    {isTopicMath(qTopicId) && (
                      <FractionMathButtons
                        value={newGroupRaw}
                        onChange={setNewGroupRaw}
                        commaSeparatedMode
                        compact
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {lang === 'ar'
                  ? 'المعايير (اختياري — معيار واحد أو أكثر مفصولة بفواصل)'
                  : 'Standards (Optional — 1 or more, comma-separated, e.g. 5.NF.A.1, MP.2)'}
              </label>
              <input
                type="text"
                placeholder={lang === 'ar' ? 'مثال: 5.NF.A.1, CCSS.MATH.5.G.A.1' : 'e.g. 5.NF.A.1, CCSS.MATH.5.G.A.1'}
                value={qStandardsRaw}
                onChange={(e) => setQStandardsRaw(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={publishingQ || editableTopics.length === 0}
              className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {publishingQ
                ? lang === 'ar'
                  ? 'جاري النشر…'
                  : 'Publishing…'
                : lang === 'ar'
                  ? 'نشر السؤال'
                  : 'Publish Question'}
            </button>
          </form>
          )}
          </CollapsibleSection>
        )}

        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 tabular-nums break-words">
                  {isOwner && qFilterOrigin === 'teachers'
                    ? lang === 'ar'
                      ? `بنك أسئلة المعلمين (${filteredQs.length})`
                      : `Teacher Question Bank (${filteredQs.length})`
                    : lang === 'ar'
                      ? `الأسئلة المنشورة (${filteredQs.length})`
                      : `Published Questions (${filteredQs.length})`}
                </h3>
                <p className="text-xs text-slate-500 break-words">
                  {isOwner
                    ? lang === 'ar'
                      ? `جميع الأسئلة التي رفعها المعلمون (${teacherBankCount}) محفوظة هنا مع تفاصيل المضيف. اختر الأسئلة لتعيينها أو إرسالها لمعلمين آخرين.`
                      : `All teacher-uploaded questions (${teacherBankCount}) are saved here with contributor details. Select questions to assign or send to other teachers.`
                    : sharedToMeCount > 0
                      ? lang === 'ar'
                        ? `يتضمن ${sharedToMeCount} سؤالاً مرسلاً إليك من مالك المنصة. اختر عدة أسئلة لتعيينها معًا.`
                        : `Includes ${sharedToMeCount} question(s) sent to you by the Platform Owner. Select multiple questions to assign together.`
                      : lang === 'ar'
                        ? 'اختر سؤالاً واحدًا أو أكثر باستخدام مربعات الاختيار لتعيينها معًا لفصل أو صف أو طلاب محددين.'
                        : 'Select one or multiple questions using checkboxes to assign them together to a class, year group, or students.'}
                </p>
              </div>
              {!readOnly && filteredQs.length > 0 && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (allVisibleSelected) {
                        setSelectedQuestionIds((prev) => prev.filter((id) => !filteredIdSet.has(id)));
                      } else {
                        setSelectedQuestionIds((prev) =>
                          Array.from(new Set([...prev, ...filteredQs.map((q) => q.id)])),
                        );
                      }
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {allVisibleSelected
                      ? lang === 'ar'
                        ? 'إلغاء تحديد الكل'
                        : 'Deselect All'
                      : lang === 'ar'
                        ? `تحديد الكل (${filteredQs.length})`
                        : `Select All (${filteredQs.length})`}
                  </button>
                  {selectedQuestionIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedQuestionIds([]);
                        setBulkAssignOpen(false);
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {lang === 'ar' ? 'مسح' : 'Clear'}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={qSearchQuery}
                  onChange={(e) => setQSearchQuery(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'ابحث بالعنوان أو المعلم أو المدرسة أو المعيار…'
                      : 'Search title, teacher, school, or standard…'
                  }
                  className="w-full rounded-lg border border-slate-200 py-1.5 ps-8 pe-3 text-sm"
                />
              </div>
              <select
                value={qFilterOrigin}
                onChange={(e) =>
                  setQFilterOrigin(e.target.value as 'all' | 'teachers' | 'shared_to_me' | 'owner' | 'mine')
                }
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
              >
                <option value="all">{lang === 'ar' ? 'كل الأسئلة' : 'All Questions'}</option>
                {isOwner && (
                  <option value="teachers">
                    {lang === 'ar' ? `بنك أسئلة المعلمين (${teacherBankCount})` : `Teacher Question Bank (${teacherBankCount})`}
                  </option>
                )}
                {currentUser.role === 'teacher' && (
                  <option value="shared_to_me">
                    {lang === 'ar' ? `مرسل من المالك (${sharedToMeCount})` : `Sent by Owner (${sharedToMeCount})`}
                  </option>
                )}
                <option value="owner">{lang === 'ar' ? 'أضافه المالك' : 'Added by Owner'}</option>
                <option value="mine">{lang === 'ar' ? 'مرفوعاتي' : 'My Uploads'}</option>
              </select>
              {isOwner && (
                <>
                  <select
                    value={qFilterSchool}
                    onChange={(e) => setQFilterSchool(e.target.value)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                  >
                    <option value="all">{lang === 'ar' ? 'كل المدارس' : 'All Schools'}</option>
                    {schools.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={qFilterTeacher}
                    onChange={(e) => setQFilterTeacher(e.target.value)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                  >
                    <option value="all">
                      {lang === 'ar' ? `كل المعلمين (${teacherContributors.length})` : `All Teachers (${teacherContributors.length})`}
                    </option>
                    {teacherContributors.map((tc) => (
                      <option key={tc.id} value={tc.id}>
                        {tc.name}
                        {tc.schoolName ? ` (${tc.schoolName})` : ''}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <select
                value={qFilterSubject}
                onChange={(e) => {
                  setQFilterSubject(e.target.value);
                  setQFilterTopic('all');
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
              >
                <option value="all">
                  {isOwnerOrAdmin
                    ? lang === 'ar'
                      ? 'كل المواد'
                      : 'All Subjects'
                    : lang === 'ar'
                      ? 'موادي'
                      : 'My Subject(s)'}
                </option>
                {(isOwnerOrAdmin ? subjects : editableSubjects).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.icon} {s.name}
                  </option>
                ))}
              </select>
              <select
                value={qFilterTopic}
                onChange={(e) => setQFilterTopic(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
              >
                <option value="all">{lang === 'ar' ? 'كل الدروس' : 'All Topics'}</option>
                {topics
                  .filter((t) => qFilterSubject === 'all' || t.subject_id === qFilterSubject)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.icon} {t.name}
                    </option>
                  ))}
              </select>
            </div>

            {selectedQuestionIds.length > 0 && !readOnly && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <p className="text-xs font-bold text-slate-900 tabular-nums">
                    {lang === 'ar'
                      ? `تم تحديد ${selectedQuestionIds.length} ${selectedQuestionIds.length === 1 ? 'سؤال' : 'أسئلة'}`
                      : `${selectedQuestionIds.length} question${selectedQuestionIds.length === 1 ? '' : 's'} selected`}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!bulkAssignOpen) {
                          setBulkAssignClassId((prev) => prev || classes[0]?.id || '');
                          setBulkAssignYearGroup((prev) => prev || yearGroupOptions[0] || '');
                        }
                        setBulkAssignOpen((prev) => !prev);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Users className="h-3.5 w-3.5" />
                      {bulkAssignOpen
                        ? lang === 'ar'
                          ? 'إخفاء التعيين الجماعي'
                          : 'Hide Bulk Assign'
                        : lang === 'ar'
                          ? `تعيين المحدد (${selectedQuestionIds.length})`
                          : `Assign Selected (${selectedQuestionIds.length})`}
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => openShareToTeachersModal(selectedQuestionIds)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {lang === 'ar'
                          ? `إرسال إلى المعلمين (${selectedQuestionIds.length})`
                          : `Send to Teachers (${selectedQuestionIds.length})`}
                      </button>
                    )}
                  </div>
                </div>

                {bulkAssignOpen && (
                  <div className="rounded-lg border border-blue-200 bg-white p-3 space-y-2.5 text-xs">
                    <p className="font-bold text-slate-900">
                      {lang === 'ar'
                        ? `تعيين جميع الأسئلة المحددة (${selectedQuestionIds.length}) إلى:`
                        : `Assign all ${selectedQuestionIds.length} selected question${selectedQuestionIds.length === 1 ? '' : 's'} to:`}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'none', label: lang === 'ar' ? 'المعلمون فقط' : 'Teachers Only' },
                          { id: 'all', label: lang === 'ar' ? 'كل الطلاب' : 'All Students' },
                          { id: 'class', label: lang === 'ar' ? 'فصل' : 'Class' },
                          { id: 'year_group', label: lang === 'ar' ? 'صف دراسي' : 'Year Group' },
                          { id: 'selected', label: lang === 'ar' ? 'طلاب محددون' : 'Specific Students' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setBulkAssignScope(opt.id)}
                          className={`rounded-lg px-2.5 py-1 font-semibold border whitespace-nowrap shrink-0 cursor-pointer ${
                            bulkAssignScope === opt.id
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {bulkAssignScope === 'class' && (
                      <select
                        value={bulkAssignClassId || classes[0]?.id || ''}
                        onChange={(e) => setBulkAssignClassId(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">{lang === 'ar' ? 'اختر الفصل…' : 'Select Class…'}</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    )}

                    {bulkAssignScope === 'year_group' && (
                      <select
                        value={bulkAssignYearGroup || yearGroupOptions[0] || ''}
                        onChange={(e) => setBulkAssignYearGroup(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">{lang === 'ar' ? 'اختر الصف الدراسي…' : 'Select Year Group…'}</option>
                        {yearGroupOptions.map((yg) => (
                          <option key={yg} value={yg}>
                            {yg}
                          </option>
                        ))}
                      </select>
                    )}

                    {bulkAssignScope === 'selected' && (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={bulkAssignStudentSearch}
                            onChange={(e) => setBulkAssignStudentSearch(e.target.value)}
                            placeholder={lang === 'ar' ? 'صفِّ الطلاب بالاسم أو الفصل…' : 'Filter students by name or class…'}
                            className="flex-1 min-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => setBulkAssignStudentIds(students.map((s) => s.id))}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {lang === 'ar' ? `تحديد الكل (${students.length})` : `Select All (${students.length})`}
                          </button>
                          <button
                            type="button"
                            onClick={() => setBulkAssignStudentIds([])}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-50 cursor-pointer"
                          >
                            {lang === 'ar' ? 'مسح' : 'Clear'}
                          </button>
                        </div>
                        <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/50 p-2 space-y-1">
                          {students.length === 0 ? (
                            <p className="text-slate-500">
                              {lang === 'ar' ? 'لا يوجد طلاب متاحون في نطاقك.' : 'No students available in your scope.'}
                            </p>
                          ) : (
                            students
                              .filter((st) => {
                                if (!bulkAssignStudentSearch.trim()) return true;
                                const q = bulkAssignStudentSearch.trim().toLowerCase();
                                const clsName = classes.find((c) => c.id === st.class_id)?.name || '';
                                return (
                                  st.full_name.toLowerCase().includes(q) ||
                                  clsName.toLowerCase().includes(q) ||
                                  (st.year_group || '').toLowerCase().includes(q)
                                );
                              })
                              .map((st) => {
                                const checked = bulkAssignStudentIds.includes(st.id);
                                const stClassName = classes.find((c) => c.id === st.class_id)?.name;
                                return (
                                  <label key={st.id} className="flex items-center gap-2 text-slate-800 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setBulkAssignStudentIds((prev) =>
                                          checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                                        )
                                      }
                                    />
                                    <span className="truncate">
                                      {st.full_name} {stClassName ? `(${stClassName})` : ''}
                                      {st.year_group ? ` · ${st.year_group}` : ''}
                                    </span>
                                  </label>
                                );
                              })
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setBulkAssignOpen(false)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 cursor-pointer"
                      >
                        {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        disabled={savingBulkAssign}
                        onClick={handleBulkAssignSubmit}
                        className="rounded-lg bg-teal-600 px-3 py-1 font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                      >
                        {savingBulkAssign
                          ? lang === 'ar'
                            ? 'جاري التعيين…'
                            : 'Assigning…'
                          : lang === 'ar'
                            ? `تطبيق على ${selectedQuestionIds.length} ${selectedQuestionIds.length === 1 ? 'سؤال' : 'أسئلة'}`
                            : `Apply to ${selectedQuestionIds.length} Question${selectedQuestionIds.length === 1 ? '' : 's'}`}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {filteredQs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center text-sm text-slate-500 break-words">
                {lang === 'ar'
                  ? 'لا توجد أسئلة تطابق عوامل التصفية الحالية. جرّب مسح الفلاتر أو ارفع سؤالاً جديدًا.'
                  : 'No questions match the current filters. Try clearing filters or upload a new question.'}
              </div>
            ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {filteredQs.map((q) => {
                const topic = topics.find((t) => t.id === q.topic_id);
                const subject = subjects.find((s) => s.id === topic?.subject_id);
                const topicName = topic?.name || q.topic_name || '';
                const subjectName = subject?.name || q.subject_name || '';
                const creatorUser = q.created_by ? users.find((u) => u.id === q.created_by) : undefined;
                const creatorRole = q.created_by_role || creatorUser?.role;
                const creatorSchoolName =
                  q.created_by_school_name ||
                  (creatorUser?.school_id ? schools.find((s) => s.id === creatorUser.school_id)?.name : null) ||
                  null;
                const isOwnerQuestion = creatorRole === 'owner';
                const assignment = questionAssignments.find(
                  (a) => a.question_id === q.id && a.teacher_id === currentUser.id,
                );
                const canDeleteQuestion = !readOnly && (isOwnerOrAdmin || q.created_by === currentUser.id);
                const canEditQuestion =
                  !readOnly &&
                  (isOwner ||
                    (currentUser.role === 'admin' && !isOwnerQuestion) ||
                    q.created_by === currentUser.id ||
                    supervisedStaffIds.has(q.created_by || ''));
                const canEditStandards =
                  !readOnly &&
                  (isOwnerOrAdmin || !q.shared_by_owner || canEditQuestion);
                const isSelected = selectedQuestionIds.includes(q.id);
                const isAssigningThis = expandedAssignQId === q.id;
                const assignedClassLabel = assignment?.class_id
                  ? classes.find((c) => c.id === assignment.class_id)?.name || assignment.class_name || 'Class'
                  : '';
                return (
                  <div
                    key={q.id}
                    className={`flex flex-col justify-between rounded-xl border p-4 space-y-3 transition-colors ${
                      isSelected ? 'border-blue-500 bg-blue-50/20 ring-1 ring-blue-500/20' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div>
                      <div className="mb-2 flex items-start justify-between gap-2">
                        {!readOnly ? (
                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectQuestion(q.id)}
                              className="h-4 w-4 rounded border-slate-300 text-blue-600"
                            />
                            <span>
                              {isSelected ? (lang === 'ar' ? 'محدد' : 'Selected') : lang === 'ar' ? 'تحديد' : 'Select'}
                            </span>
                          </label>
                        ) : (
                          <span />
                        )}
                        <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                          {lang === 'ar' ? `${q.points} نقطة` : `${q.points} pts`}
                        </span>
                      </div>
                      {q.image_url && (
                        <img
                          src={q.image_url}
                          alt={q.title}
                          referrerPolicy="no-referrer"
                          onClick={() => onOpenZoom(q.image_url)}
                          className="h-36 w-full cursor-zoom-in rounded bg-slate-50 object-contain"
                        />
                      )}
                      {q.audio_url && (
                        <div className="mt-2 rounded-lg border border-teal-200 bg-teal-50/60 p-2">
                          <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-teal-900">
                            <Headphones className="h-3.5 w-3.5 text-teal-700" />
                            <span>{q.audio_name || (lang === 'ar' ? 'ملف استماع' : 'Listening Audio')}</span>
                          </div>
                          <audio controls preload="metadata" src={q.audio_url} className="h-8 w-full" />
                        </div>
                      )}
                      <p className="mt-2 text-xs text-slate-500 break-words">
                        {subjectName ? `${subjectName} · ` : ''}
                        {topicName ? `${topicName} · ` : ''}
                        {q.stage}
                        {q.target_year_group ? ` · ${q.target_year_group}` : ''}
                        {q.audio_url ? (lang === 'ar' ? ' · ملف استماع' : ' · Listening Audio') : ''}
                        {q.answer_mode === 'match'
                          ? lang === 'ar'
                            ? ' · توصيل الأزواج'
                            : ' · Match Pairs'
                          : q.answer_mode === 'mcq'
                            ? lang === 'ar'
                              ? ' · اختيار من متعدد'
                              : ' · Multiple Choice'
                            : q.answer_mode === 'explanation'
                              ? lang === 'ar'
                                ? ' · تقييم المعنى بالذكاء'
                                : ' · AI Meaning Check'
                              : ''}
                        {q.created_by_name
                          ? `${lang === 'ar' ? ' · أضافه ' : ' · Added by '}${q.created_by_name}${creatorSchoolName ? ` (${creatorSchoolName})` : ''}`
                          : ''}
                      </p>
                      <h4 className="mt-1 text-sm font-bold text-slate-900 break-words">
                        <MathFormattedText text={q.title} />
                      </h4>
                      {q.standards && q.standards.length > 0 && (
                        <p className="mt-1 text-[11px] font-medium text-teal-800 break-words">
                          {lang === 'ar' ? 'المعايير:' : 'Standards:'} {q.standards.join(' · ')}
                        </p>
                      )}
                      {q.shared_by_owner && currentUser.role === 'teacher' && (
                        <p className="mt-1 text-[11px] font-semibold text-teal-700 break-words">
                          {lang === 'ar' ? 'مرسل من مالك المنصة · المؤلف الأصلي:' : 'Sent by Platform Owner · Original author:'}{' '}
                          {q.created_by_name || (lang === 'ar' ? 'معلم' : 'Teacher')}
                          {creatorSchoolName ? ` (${creatorSchoolName})` : ''}
                        </p>
                      )}
                      {isOwner && q.shared_to_teachers && q.shared_to_teachers.length > 0 && (
                        <p className="mt-1 text-[11px] font-semibold text-blue-700 tabular-nums break-words">
                          {lang === 'ar'
                            ? `مرسل إلى ${q.shared_to_teachers.length} ${q.shared_to_teachers.length === 1 ? 'معلم' : 'معلمين'}: `
                            : `Sent to ${q.shared_to_teachers.length} teacher${q.shared_to_teachers.length === 1 ? '' : 's'}: `}
                          {q.shared_to_teachers.map((st) => st.teacher_name).join(', ')}
                        </p>
                      )}
                      {q.answer_mode === 'match' && q.match_pairs && q.match_pairs.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {q.match_pairs.map((pair, idx) => (
                            <div
                              key={idx}
                              className="flex items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50/40 px-2.5 py-1 text-xs"
                            >
                              <span className="font-medium text-slate-800 break-words min-w-0">{pair.left}</span>
                              <span className="font-bold text-indigo-700 break-words min-w-0">↔ {pair.right}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {q.answer_mode === 'mcq' && q.mcq_options && q.mcq_options.length > 0 && (
                        <div className="mt-2 grid grid-cols-1 gap-1.5">
                          {q.mcq_options.map((opt, idx) => {
                            const isCorrect = q.answer_groups?.[0]?.values?.some(
                              (v) => v.trim().toLowerCase() === opt.trim().toLowerCase(),
                            );
                            return (
                              <div
                                key={idx}
                                className={`rounded-lg border px-2.5 py-1 text-xs break-words ${
                                  isCorrect
                                    ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-900'
                                    : 'border-slate-200 bg-slate-50 text-slate-700'
                                }`}
                              >
                                {String.fromCharCode(65 + idx)}. {opt}
                                {isCorrect ? ' ✓' : ''}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {(q.answer_mode === 'short' || q.answer_mode === 'explanation' || !q.answer_mode) &&
                        q.answer_groups &&
                        q.answer_groups.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {q.answer_groups.map((grp, gIdx) => (
                              <div
                                key={gIdx}
                                className="rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-xs text-slate-700 break-words"
                              >
                                {grp.prompt?.trim() ? (
                                  <div>
                                    <span className="font-semibold text-slate-900">
                                      {q.answer_groups!.length > 1
                                        ? lang === 'ar'
                                          ? `الخانة ${gIdx + 1}: `
                                          : `Slot ${gIdx + 1}: `
                                        : ''}
                                      {grp.prompt.trim()}
                                    </span>
                                    <span className="ms-1.5 text-slate-500">
                                      → <MathFormattedText text={(grp.values || []).join(', ')} />
                                    </span>
                                  </div>
                                ) : (
                                  <div>
                                    <span className="font-semibold text-slate-600">
                                      {q.answer_groups!.length > 1
                                        ? lang === 'ar'
                                          ? `الخانة ${gIdx + 1}: `
                                          : `Slot ${gIdx + 1}: `
                                        : lang === 'ar'
                                          ? 'الإجابة: '
                                          : 'Answer: '}
                                    </span>
                                    <span>{(grp.values || []).join(', ')}</span>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                      {(isOwnerQuestion || assignment) && (
                        <div className="mt-2 text-[11px] font-semibold break-words">
                          {assignment?.scope === 'all' ? (
                            <span className="text-emerald-700">
                              {isOwnerQuestion ? (lang === 'ar' ? 'سؤال المالك · ' : 'Owner Question · ') : ''}
                              {lang === 'ar' ? 'معين لجميع الطلاب' : 'Assigned to All Students'}
                            </span>
                          ) : assignment?.scope === 'class' ? (
                            <span className="text-blue-700">
                              {isOwnerQuestion ? (lang === 'ar' ? 'سؤال المالك · ' : 'Owner Question · ') : ''}
                              {lang === 'ar' ? `معين للفصل: ${assignedClassLabel}` : `Assigned to Class: ${assignedClassLabel}`}
                            </span>
                          ) : assignment?.scope === 'year_group' ? (
                            <span className="text-indigo-700">
                              {isOwnerQuestion ? (lang === 'ar' ? 'سؤال المالك · ' : 'Owner Question · ') : ''}
                              {lang === 'ar'
                                ? `معين للصف الدراسي: ${assignment.year_group}`
                                : `Assigned to Year Group: ${assignment.year_group}`}
                            </span>
                          ) : assignment?.scope === 'selected' ? (
                            <span className="text-teal-700 tabular-nums">
                              {isOwnerQuestion ? (lang === 'ar' ? 'سؤال المالك · ' : 'Owner Question · ') : ''}
                              {lang === 'ar'
                                ? `معين لـ ${assignment.student_ids.length} طالب`
                                : `Assigned to ${assignment.student_ids.length} Student(s)`}
                            </span>
                          ) : isOwnerQuestion ? (
                            <span className="text-amber-700">
                              {isOwnerOrAdmin
                                ? lang === 'ar'
                                  ? 'سؤال المالك · يظهر للمعلمين فقط حتى يتم تعيينه'
                                  : 'Owner Question · Visible to Teachers Only Until Assigned'
                                : lang === 'ar'
                                  ? 'أضافه المالك · للمعلمين فقط (غير معين)'
                                  : 'Added by Owner · Teachers Only (Unassigned)'}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-1.5">
                          {q.image_url && (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenMeasure(q.image_url, 'protractor', q.image_width_cm)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <Compass className="h-3 w-3 text-teal-600" />
                                {lang === 'ar' ? 'منقلة' : 'Protractor'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenMeasure(q.image_url, 'ruler', q.image_width_cm)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <Ruler className="h-3 w-3 text-amber-600" />
                                {lang === 'ar' ? 'مسطرة' : 'Ruler'}
                              </button>
                            </>
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => openAssignEditor(q)}
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                            >
                              <Users className="h-3 w-3" />
                              {assignment
                                ? lang === 'ar'
                                  ? 'تعديل التعيين'
                                  : 'Edit Assignment'
                                : lang === 'ar'
                                  ? 'تعيين طلاب'
                                  : 'Assign Students'}
                            </button>
                          )}
                          {isOwner && !readOnly && (
                            <button
                              type="button"
                              onClick={() => openShareToTeachersModal([q.id])}
                              className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                            >
                              <Send className="h-3 w-3" />
                              {lang === 'ar' ? 'إرسال للمعلمين' : 'Send to Teachers'}
                            </button>
                          )}
                          {canEditQuestion && (
                            <button
                              type="button"
                              onClick={() => openEditQuestionModal(q)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" />
                              {lang === 'ar' ? 'تعديل السؤال والإجابات' : 'Edit Q & Answers'}
                            </button>
                          )}
                          {canEditStandards && (
                            <button
                              type="button"
                              onClick={() => {
                                if (editingStdQId === q.id) {
                                  setEditingStdQId(null);
                                } else {
                                  setEditingStdQId(q.id);
                                  setDraftStdInput((q.standards || []).join(', '));
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              {lang === 'ar' ? 'المعايير' : 'Standards'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setExpandedSeenQId(expandedSeenQId === q.id ? null : q.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Eye className="h-3 w-3 text-teal-600" />
                            {lang === 'ar' ? `شوهد (${q.seen_by?.length || 0})` : `Seen (${q.seen_by?.length || 0})`}
                          </button>
                        </div>
                        {canDeleteQuestion && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/questions/${q.id}`, { method: 'DELETE' });
                                setSelectedQuestionIds((prev) => prev.filter((id) => id !== q.id));
                                onNotify(lang === 'ar' ? 'تم حذف السؤال.' : 'Question deleted.', 'info');
                                await onRefresh();
                              } catch (err: any) {
                                onNotify(
                                  err.message || (lang === 'ar' ? 'تعذر حذف السؤال.' : 'Could not delete question.'),
                                  'error',
                                );
                              }
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> {lang === 'ar' ? 'حذف' : 'Delete'}
                          </button>
                        )}
                      </div>

                      {expandedSeenQId === q.id && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-800">
                              {lang === 'ar'
                                ? `الطلاب وأولياء الأمور الذين شاهدوا السؤال (${q.seen_by?.length || 0})`
                                : `Students & Parents Who Viewed Question (${q.seen_by?.length || 0})`}
                            </span>
                          </div>
                          {!q.seen_by || q.seen_by.length === 0 ? (
                            <p className="text-[11px] text-slate-500">
                              {lang === 'ar'
                                ? 'لم يشاهد أي طالب أو ولي أمر هذا السؤال بعد.'
                                : 'No students or parents have viewed this question yet.'}
                            </p>
                          ) : (
                            <div className="max-h-40 overflow-y-auto space-y-1">
                              {q.seen_by.map((v) => (
                                <div
                                  key={v.viewer_id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-slate-100 px-2.5 py-1.5 text-[11px]"
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-semibold text-slate-800 truncate">{v.viewer_name}</span>
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                        v.viewer_role === 'parent'
                                          ? 'bg-indigo-100 text-indigo-800'
                                          : 'bg-emerald-100 text-emerald-800'
                                      }`}
                                    >
                                      {v.viewer_role === 'parent'
                                        ? lang === 'ar'
                                          ? 'ولي أمر'
                                          : 'parent'
                                        : lang === 'ar'
                                          ? 'طالب'
                                          : 'student'}
                                    </span>
                                  </div>
                                  <span className="text-[10px] text-slate-500 tabular-nums">
                                    {lang === 'ar' ? 'آخر مشاهدة ' : 'Last seen '}
                                    {new Date(v.last_seen_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                    {v.view_count > 1 ? ` · ${v.view_count}×` : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {editingStdQId === q.id && !readOnly && (
                        <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 space-y-2 text-xs">
                          <label className="block font-semibold text-teal-950">
                            {lang === 'ar'
                              ? 'تعديل المعايير (معيار واحد أو أكثر مفصولة بفواصل)'
                              : 'Edit Standards (comma-separated, 1 or more)'}
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={draftStdInput}
                              onChange={(e) => setDraftStdInput(e.target.value)}
                              placeholder={lang === 'ar' ? 'مثال: 5.NF.A.1, MP.2' : 'e.g. 5.NF.A.1, MP.2'}
                              className="flex-1 min-w-[min(100%,180px)] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              disabled={savingStd}
                              onClick={async () => {
                                setSavingStd(true);
                                try {
                                  const standards = draftStdInput
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean);
                                  await apiRequest(`/api/questions/${q.id}/standards`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ standards }),
                                  });
                                  setEditingStdQId(null);
                                  onNotify(
                                    lang === 'ar' ? 'تم تحديث معايير السؤال!' : 'Question standards updated!',
                                    'success',
                                  );
                                  await onRefresh();
                                } catch (err: any) {
                                  onNotify(
                                    err.message || (lang === 'ar' ? 'تعذر تحديث المعايير.' : 'Could not update standards.'),
                                    'error',
                                  );
                                } finally {
                                  setSavingStd(false);
                                }
                              }}
                              className="rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                            >
                              {savingStd ? (lang === 'ar' ? 'جاري الحفظ…' : 'Saving…') : lang === 'ar' ? 'حفظ' : 'Save'}
                            </button>
                          </div>
                        </div>
                      )}

                      {isAssigningThis && !readOnly && (
                        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-2.5 text-xs">
                          <p className="font-bold text-slate-900">
                            {lang === 'ar' ? 'تعيين السؤال إلى' : 'Assign Question To'}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                { id: 'none', label: lang === 'ar' ? 'المعلمون فقط' : 'Teachers Only' },
                                { id: 'all', label: lang === 'ar' ? 'كل الطلاب' : 'All Students' },
                                { id: 'class', label: lang === 'ar' ? 'فصل' : 'Class' },
                                { id: 'year_group', label: lang === 'ar' ? 'صف دراسي' : 'Year Group' },
                                { id: 'selected', label: lang === 'ar' ? 'طلاب' : 'Students' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setDraftAssignScope(opt.id)}
                                className={`rounded-lg px-2.5 py-1 font-semibold border cursor-pointer ${
                                  draftAssignScope === opt.id
                                    ? 'bg-blue-700 text-white border-blue-700'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>

                          {draftAssignScope === 'class' && (
                            <select
                              value={draftAssignClassId}
                              onChange={(e) => setDraftAssignClassId(e.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            >
                              <option value="">{lang === 'ar' ? 'اختر الفصل…' : 'Select Class…'}</option>
                              {classes.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          )}

                          {draftAssignScope === 'year_group' && (
                            <select
                              value={draftAssignYearGroup}
                              onChange={(e) => setDraftAssignYearGroup(e.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            >
                              <option value="">{lang === 'ar' ? 'اختر الصف الدراسي…' : 'Select Year Group…'}</option>
                              {yearGroupOptions.map((yg) => (
                                <option key={yg} value={yg}>
                                  {yg}
                                </option>
                              ))}
                            </select>
                          )}

                          {draftAssignScope === 'selected' && (
                            <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 space-y-1">
                              {students.length === 0 ? (
                                <p className="text-slate-500">
                                  {lang === 'ar' ? 'لا يوجد طلاب معينون لحسابك.' : 'No students assigned to your account.'}
                                </p>
                              ) : (
                                students.map((st) => {
                                  const checked = draftAssignStudentIds.includes(st.id);
                                  const stClassName = classes.find((c) => c.id === st.class_id)?.name;
                                  return (
                                    <label key={st.id} className="flex items-center gap-2 text-slate-800 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setDraftAssignStudentIds((prev) =>
                                            checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                                          )
                                        }
                                      />
                                      <span className="truncate">
                                        {st.full_name} {stClassName ? `(${stClassName})` : ''}
                                        {st.year_group ? ` · ${st.year_group}` : ''}
                                      </span>
                                    </label>
                                  );
                                })
                              )}
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setExpandedAssignQId(null)}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 cursor-pointer"
                            >
                              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              disabled={savingAssign}
                              onClick={() => handleSaveQuestionAssignment(q.id)}
                              className="rounded-lg bg-teal-600 px-3 py-1 font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                            >
                              {savingAssign
                                ? lang === 'ar'
                                  ? 'جاري الحفظ…'
                                  : 'Saving…'
                                : lang === 'ar'
                                  ? 'حفظ التعيين'
                                  : 'Save Assignment'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>

        {/* Edit Published Question & Answers Modal */}
        {editingQuestion && !readOnly && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-sm">
            <form
              onSubmit={handleSaveQuestionEdit}
              className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-5 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-slate-900 break-words">
                    {lang === 'ar' ? 'تعديل السؤال المنشور والإجابات' : 'Edit Published Question & Answers'}
                  </h3>
                  <p className="text-xs text-slate-500 break-words">
                    {lang === 'ar'
                      ? 'حدّث نص السؤال، الدرس، الصف الدراسي، النقاط، نوع الإجابة، أسئلة الخانات، أو الإجابات المقبولة.'
                      : 'Update the question prompt, topic, year group, points, answer type, slot questions, or accepted answers.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingQuestion(null)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0"
                >
                  {lang === 'ar' ? 'إغلاق' : 'Close'}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'عنوان / نص السؤال' : 'Question Title / Prompt'}
                  </label>
                  <input
                    type="text"
                    required
                    value={editQTitle}
                    onChange={(e) => setEditQTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  {isTopicMath(editQTopicId) && (
                    <FractionMathButtons value={editQTitle} onChange={setEditQTitle} compact />
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'الدرس' : 'Topic'}
                  </label>
                  <select
                    required
                    value={editQTopicId}
                    onChange={(e) => setEditQTopicId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {editableTopics.map((t) => {
                      const sub = subjects.find((s) => s.id === t.subject_id);
                      return (
                        <option key={t.id} value={t.id}>
                          {sub ? `${sub.name} — ${t.name}` : t.name}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'المرحلة / الصف' : 'Stage / Grade Level'}
                  </label>
                  <input
                    type="text"
                    value={editQStage}
                    onChange={(e) => setEditQStage(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'الصف الدراسي المستهدف' : 'Target Year Group'}
                  </label>
                  <select
                    value={editQYearGroup}
                    onChange={(e) => setEditQYearGroup(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">{lang === 'ar' ? 'كل الصفوف الدراسية' : 'All Year Groups'}</option>
                    {yearGroupOptions.map((yg) => (
                      <option key={yg} value={yg}>
                        {yg}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {lang === 'ar' ? 'النقاط' : 'Points'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={editQPoints}
                      onChange={(e) => setEditQPoints(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {lang === 'ar' ? 'العرض (سم)' : 'Width (cm)'}
                    </label>
                    <input
                      type="number"
                      step={0.1}
                      min={1}
                      placeholder={lang === 'ar' ? 'اختياري' : 'Optional'}
                      value={editQWidthCm}
                      onChange={(e) => setEditQWidthCm(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'وسوم المعايير (مفصولة بفواصل)' : 'Standards Tags (comma-separated)'}
                  </label>
                  <input
                    type="text"
                    value={editQStandardsRaw}
                    onChange={(e) => setEditQStandardsRaw(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: 5.NF.A.1, CAM-M-5Gg.02' : 'e.g. 5.NF.A.1, CAM-M-5Gg.02'}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Image & Audio replacement */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'صورة السؤال' : 'Question Image'}
                  </label>
                  {editQImageUrl && !editQNewImageFile && (
                    <div className="flex items-center gap-2">
                      <img
                        src={editQImageUrl}
                        alt={lang === 'ar' ? 'صورة السؤال الحالية' : 'Current question diagram'}
                        className="h-14 w-20 rounded border border-slate-200 bg-white object-contain"
                      />
                      {editQMode !== 'short' && (
                        <button
                          type="button"
                          onClick={() => setEditQImageUrl('')}
                          className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'إزالة الصورة' : 'Remove Image'}
                        </button>
                      )}
                    </div>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setEditQNewImageFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-slate-600 file:me-2 file:rounded-lg file:border-0 file:bg-blue-50 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-blue-700"
                  />
                </div>
                {(canAttachAudio || editQAudioUrl) && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      {lang === 'ar' ? 'ملف الاستماع الصوتي' : 'Listening Audio'}
                    </label>
                    {editQAudioUrl && !editQNewAudioFile && (
                      <div className="flex items-center justify-between gap-2 rounded bg-white px-2 py-1 border border-slate-200 text-xs">
                        <span className="truncate text-teal-800">
                          {editQAudioName || (lang === 'ar' ? 'صوت مرفق' : 'Attached audio')}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditQAudioUrl(null);
                            setEditQAudioName(null);
                          }}
                          className="text-rose-600 font-semibold hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'إزالة' : 'Remove'}
                        </button>
                      </div>
                    )}
                    {canAttachAudio && (
                      <input
                        type="file"
                        accept="audio/*"
                        onChange={(e) => setEditQNewAudioFile(e.target.files?.[0] || null)}
                        className="block w-full text-xs text-slate-600 file:me-2 file:rounded-lg file:border-0 file:bg-teal-50 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-teal-700"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Answer Mode Selector */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    {lang === 'ar' ? 'نوع الإجابة والحلول' : 'Answer Type & Solutions'}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'short', label: lang === 'ar' ? 'خانات إجابة قصيرة' : 'Short Answer Slots' },
                        { id: 'mcq', label: lang === 'ar' ? 'اختيار من متعدد' : 'Multiple Choice' },
                        { id: 'match', label: lang === 'ar' ? 'توصيل الأزواج' : 'Match Pairs' },
                        { id: 'explanation', label: lang === 'ar' ? 'شرح بالذكاء الاصطناعي' : 'AI Explanation' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setEditQMode(m.id)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                          editQMode === m.id
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {editQMode === 'short' && (
                  <div className="space-y-2.5">
                    {editQShortSlots.map((slot, sIdx) => (
                      <div key={sIdx} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-700">
                            {lang === 'ar' ? `الخانة ${sIdx + 1}` : `Slot ${sIdx + 1}`}
                          </span>
                          {editQShortSlots.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditQShortSlots((prev) => prev.filter((_, idx) => idx !== sIdx))
                              }
                              className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                            >
                              {lang === 'ar' ? 'إزالة الخانة' : 'Remove Slot'}
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          placeholder={
                            lang === 'ar'
                              ? `سؤال أو عنوان اختياري للخانة ${sIdx + 1}`
                              : `Optional question/label for Slot ${sIdx + 1} (e.g. Find angle a)`
                          }
                          value={slot.prompt}
                          onChange={(e) =>
                            setEditQShortSlots((prev) =>
                              prev.map((row, idx) => (idx === sIdx ? { ...row, prompt: e.target.value } : row)),
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          required
                          placeholder={
                            lang === 'ar'
                              ? 'الإجابات المقبولة، مفصولة بفاصلة (مثال: 48، 48 درجة)'
                              : 'Accepted answer(s), comma-separated (e.g. 48, 48 deg)'
                          }
                          value={slot.answers}
                          onChange={(e) =>
                            setEditQShortSlots((prev) =>
                              prev.map((row, idx) => (idx === sIdx ? { ...row, answers: e.target.value } : row)),
                            )
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        {isTopicMath(editQTopicId) && (
                          <FractionMathButtons
                            value={slot.answers}
                            onChange={(nextAns) =>
                              setEditQShortSlots((prev) =>
                                prev.map((row, idx) => (idx === sIdx ? { ...row, answers: nextAns } : row)),
                              )
                            }
                            commaSeparatedMode
                            compact
                          />
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setEditQShortSlots((prev) => [...prev, { prompt: '', answers: '' }])
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" /> {lang === 'ar' ? 'إضافة خانة إجابة أخرى' : 'Add Another Answer Slot'}
                    </button>
                  </div>
                )}

                {editQMode === 'mcq' && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-slate-500">
                      {lang === 'ar'
                        ? 'اختر الدائرة بجانب الإجابة الصحيحة.'
                        : 'Select the radio button next to the correct option.'}
                    </p>
                    {editQMcqOptions.map((opt, oIdx) => (
                      <div key={oIdx} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="edit-q-mcq-correct"
                          checked={editQMcqCorrectIdx === oIdx}
                          onChange={() => setEditQMcqCorrectIdx(oIdx)}
                        />
                        <input
                          type="text"
                          value={opt}
                          placeholder={
                            lang === 'ar'
                              ? `الاختيار ${String.fromCharCode(65 + oIdx)}`
                              : `Option ${String.fromCharCode(65 + oIdx)}`
                          }
                          onChange={(e) =>
                            setEditQMcqOptions((prev) =>
                              prev.map((val, idx) => (idx === oIdx ? e.target.value : val)),
                            )
                          }
                          className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                        {editQMcqOptions.length > 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditQMcqOptions((prev) => prev.filter((_, idx) => idx !== oIdx));
                              if (editQMcqCorrectIdx >= oIdx && editQMcqCorrectIdx > 0) {
                                setEditQMcqCorrectIdx((c) => Math.max(0, c - 1));
                              }
                            }}
                            className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'إزالة' : 'Remove'}
                          </button>
                        )}
                      </div>
                    ))}
                    {editQMcqOptions.length < 8 && (
                      <button
                        type="button"
                        onClick={() => setEditQMcqOptions((prev) => [...prev, ''])}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" /> {lang === 'ar' ? 'إضافة اختيار' : 'Add Option'}
                      </button>
                    )}
                  </div>
                )}

                {editQMode === 'match' && (
                  <MatchPairsEditor pairs={editQMatchPairs} onChange={setEditQMatchPairs} />
                )}

                {editQMode === 'explanation' && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      placeholder={lang === 'ar' ? 'سؤال فرعي اختياري' : 'Optional sub-question prompt'}
                      value={editQExplanationPrompt}
                      onChange={(e) => setEditQExplanationPrompt(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <textarea
                      rows={3}
                      required
                      placeholder={
                        lang === 'ar'
                          ? 'المعنى النموذجي / الشرح المتوقع للتصحيح بالذكاء الاصطناعي'
                          : 'Model meaning / expected explanation for AI checking'
                      }
                      value={editQExplanationText}
                      onChange={(e) => setEditQExplanationText(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingQuestion(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingQuestionEdit}
                  className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                >
                  {savingQuestionEdit
                    ? lang === 'ar'
                      ? 'جاري حفظ التعديلات…'
                      : 'Saving Changes…'
                    : lang === 'ar'
                      ? 'حفظ تعديلات السؤال'
                      : 'Save Question Changes'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Owner Send Questions to Other Teachers Modal */}
        {shareModalQIds.length > 0 && isOwner && !readOnly && (() => {
          const modalQuestions = questions.filter((q) => shareModalQIds.includes(q.id));
          const singleSharedQuestion = modalQuestions.length === 1 ? modalQuestions[0] : null;
          const visibleTeachers = teachers.filter((t) => {
            if (shareTeacherSchoolFilter !== 'all' && (t.school_id || '') !== shareTeacherSchoolFilter) {
              return false;
            }
            if (shareTeacherSearch.trim()) {
              const q = shareTeacherSearch.trim().toLowerCase();
              const scName = schools.find((s) => s.id === t.school_id)?.name || '';
              if (
                !t.full_name.toLowerCase().includes(q) &&
                !(t.email || '').toLowerCase().includes(q) &&
                !scName.toLowerCase().includes(q)
              ) {
                return false;
              }
            }
            return true;
          });

          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-sm">
              <form
                onSubmit={handleSendQuestionsToTeachers}
                className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 sm:p-6 shadow-2xl space-y-4"
              >
                <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div className="min-w-0">
                    <h3 className="text-lg font-bold text-slate-900 break-words">
                      {lang === 'ar'
                        ? `إرسال ${modalQuestions.length === 1 ? 'السؤال' : 'الأسئلة'} إلى المعلمين`
                        : `Send Question${modalQuestions.length === 1 ? '' : 's'} to Teachers`}
                    </h3>
                    <p className="text-xs text-slate-500 break-words">
                      {lang === 'ar'
                        ? `سيظهر ${modalQuestions.length === 1 ? 'هذا السؤال' : `هذه الأسئلة (${modalQuestions.length})`} في بنك أسئلة المستلمين ويمكنهم تعيينها لطلابهم.`
                        : `Recipients will see ${modalQuestions.length === 1 ? 'this question' : `these ${modalQuestions.length} questions`} in their Question Bank and can assign ${modalQuestions.length === 1 ? 'it' : 'them'} to their students.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShareModalQIds([])}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0"
                  >
                    {lang === 'ar' ? 'إغلاق' : 'Close'}
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5 text-xs">
                  <p className="font-bold text-slate-800 tabular-nums">
                    {lang === 'ar'
                      ? `الأسئلة المحددة (${modalQuestions.length})`
                      : `Selected Question${modalQuestions.length === 1 ? '' : 's'} (${modalQuestions.length})`}
                  </p>
                  <div className="max-h-24 overflow-y-auto space-y-1 text-slate-700">
                    {modalQuestions.map((mq) => (
                      <div key={mq.id} className="truncate">
                        • {mq.title}
                        {mq.created_by_name
                          ? `${lang === 'ar' ? ' (أضافه ' : ' (Added by '}${mq.created_by_name})`
                          : ''}
                      </div>
                    ))}
                  </div>
                </div>

                {singleSharedQuestion?.shared_to_teachers && singleSharedQuestion.shared_to_teachers.length > 0 && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 space-y-2 text-xs">
                    <p className="font-bold text-slate-900 tabular-nums">
                      {lang === 'ar'
                        ? `تم الإرسال مسبقًا إلى (${singleSharedQuestion.shared_to_teachers.length})`
                        : `Already Sent To (${singleSharedQuestion.shared_to_teachers.length})`}
                    </p>
                    <div className="space-y-1.5 max-h-28 overflow-y-auto">
                      {singleSharedQuestion.shared_to_teachers.map((st) => {
                        const revokeKey = `${singleSharedQuestion.id}:${st.teacher_id}`;
                        return (
                          <div
                            key={st.teacher_id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5"
                          >
                            <span className="truncate font-medium text-slate-800">
                              {st.teacher_name}
                              {st.school_name ? ` · ${st.school_name}` : ''}
                            </span>
                            <button
                              type="button"
                              disabled={revokingShareKey === revokeKey}
                              onClick={() => handleRevokeTeacherShare(singleSharedQuestion.id, st.teacher_id)}
                              className="text-xs font-semibold text-rose-600 hover:underline disabled:opacity-50 shrink-0 cursor-pointer"
                            >
                              {revokingShareKey === revokeKey
                                ? lang === 'ar'
                                  ? 'جاري الإزالة…'
                                  : 'Removing…'
                                : lang === 'ar'
                                  ? 'إزالة'
                                  : 'Remove'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[160px]">
                      <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={shareTeacherSearch}
                        onChange={(e) => setShareTeacherSearch(e.target.value)}
                        placeholder={
                          lang === 'ar'
                            ? 'ابحث عن معلم بالاسم أو البريد أو المدرسة…'
                            : 'Search teachers by name, email, or school…'
                        }
                        className="w-full rounded-lg border border-slate-300 py-1.5 ps-8 pe-3 text-xs"
                      />
                    </div>
                    <select
                      value={shareTeacherSchoolFilter}
                      onChange={(e) => setShareTeacherSchoolFilter(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="all">{lang === 'ar' ? 'كل المدارس' : 'All Schools'}</option>
                      {schools.map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          {sc.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 tabular-nums">
                      {lang === 'ar'
                        ? `اختر المعلمين (${shareTargetTeacherIds.length} محدد)`
                        : `Select Teachers (${shareTargetTeacherIds.length} selected)`}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setShareTargetTeacherIds((prev) =>
                            Array.from(new Set([...prev, ...visibleTeachers.map((t) => t.id)])),
                          )
                        }
                        className="font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        {lang === 'ar'
                          ? `تحديد كل الظاهرين (${visibleTeachers.length})`
                          : `Select All Visible (${visibleTeachers.length})`}
                      </button>
                      {shareTargetTeacherIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShareTargetTeacherIds([])}
                          className="font-semibold text-slate-500 hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'مسح' : 'Clear'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 p-2.5 space-y-1.5 text-xs">
                    {visibleTeachers.length === 0 ? (
                      <p className="p-2 text-center text-slate-500">
                        {lang === 'ar' ? 'لا توجد حسابات معلمين تطابق بحثك.' : 'No teacher accounts match your search.'}
                      </p>
                    ) : (
                      visibleTeachers.map((t) => {
                        const checked = shareTargetTeacherIds.includes(t.id);
                        const tSchool =
                          schools.find((s) => s.id === t.school_id)?.name ||
                          (lang === 'ar' ? 'مدرسة غير معينة' : 'Unassigned School');
                        const tSubjects = (t.subject_ids || [])
                          .map((sid) => subjects.find((s) => s.id === sid)?.name)
                          .filter(Boolean)
                          .join(', ');
                        const alreadySent = Boolean(
                          singleSharedQuestion?.shared_to_teachers?.some((st) => st.teacher_id === t.id),
                        );
                        return (
                          <label
                            key={t.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 cursor-pointer hover:bg-slate-50"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setShareTargetTeacherIds((prev) =>
                                    checked ? prev.filter((id) => id !== t.id) : [...prev, t.id],
                                  )
                                }
                              />
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-slate-900">{t.full_name}</p>
                                <p className="truncate text-[11px] text-slate-500">
                                  {tSchool}
                                  {tSubjects ? ` · ${tSubjects}` : ''}
                                </p>
                              </div>
                            </div>
                            {alreadySent && (
                              <span className="text-[11px] font-semibold text-blue-700 shrink-0">
                                {lang === 'ar' ? 'أُرسل مسبقًا' : 'Already sent'}
                              </span>
                            )}
                          </label>
                        );
                      })
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {lang === 'ar' ? 'ملاحظة اختيارية للمعلمين' : 'Optional Note to Teachers'}
                    </label>
                    <input
                      type="text"
                      value={shareNote}
                      onChange={(e) => setShareNote(e.target.value)}
                      placeholder={
                        lang === 'ar'
                          ? 'مثال: مجموعة تدريبية مقترحة لدرس الكسور للصف الخامس'
                          : 'e.g. Recommended practice set for Stage 5 fractions'
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => setShareModalQIds([])}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={sendingShare || shareTargetTeacherIds.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sendingShare
                      ? lang === 'ar'
                        ? 'جاري الإرسال…'
                        : 'Sending…'
                      : lang === 'ar'
                        ? `إرسال إلى ${shareTargetTeacherIds.length} ${shareTargetTeacherIds.length === 1 ? 'معلم' : 'معلمين'}`
                        : `Send to ${shareTargetTeacherIds.length} Teacher${shareTargetTeacherIds.length === 1 ? '' : 's'}`}
                  </button>
                </div>
              </form>
            </div>
          );
        })()}
      </div>
    );
  }

  // --- CLASSROOM MANAGEMENT (Teacher / Admin) ---
  const resolveStudentYearGroup = (s: UserProfile): string => {
    if (s.year_group && s.year_group.trim()) return s.year_group.trim();
    const cls = s.class_id ? classes.find((c) => c.id === s.class_id) : undefined;
    return (cls?.year_group || cls?.stage || '').trim();
  };

  const pendingLoginCount = students.filter(
    (s) => Boolean(s.credentials_pending || !s.username),
  ).length;

  const classroomFilteredBase = students.filter((s) => {
    if (classroomFilterClassId !== 'all') {
      if (classroomFilterClassId === '__unassigned__') {
        if (s.class_id) return false;
      } else if (s.class_id !== classroomFilterClassId) {
        return false;
      }
    }
    if (classroomFilterYearGroup !== 'all') {
      const yg = resolveStudentYearGroup(s);
      if (yg.toLowerCase() !== classroomFilterYearGroup.toLowerCase()) return false;
    }
    if (classroomFilterLoginStatus !== 'all') {
      const isPending = Boolean(s.credentials_pending || !s.username);
      if (classroomFilterLoginStatus === 'pending' && !isPending) return false;
      if (classroomFilterLoginStatus === 'ready' && isPending) return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (
        !s.full_name.toLowerCase().includes(q) &&
        !(s.username || '').toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  const rankedStudents = assignPlaces(classroomFilteredBase);
  const avgScore = classroomFilteredBase.length
    ? Math.round(classroomFilteredBase.reduce((a, s) => a + (s.score || 0), 0) / classroomFilteredBase.length)
    : 0;
  const hasClassroomFilters =
    classroomFilterClassId !== 'all' ||
    classroomFilterYearGroup !== 'all' ||
    classroomFilterLoginStatus !== 'all' ||
    Boolean(search.trim());

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 min-w-0">
        <div className="flex-1 min-w-[min(100%,240px)]">
          <h2 className="text-2xl font-bold text-slate-900 break-words">
            {lang === 'ar' ? 'إدارة الفصول والطلاب والمستخدمين' : 'Classroom & User Management'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {lang === 'ar'
              ? 'صنّف الطلاب حسب الصف الدراسي أو الفصل، ونظّم القوائم، وصدّر الترتيب إلى PDF أو Excel.'
              : 'Filter students by Year Group or Class, organize rosters, and export leaderboards to PDF or Excel.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {resolvedScopedSchool && (
            <button
              type="button"
              onClick={() => setPortalQrSchool(resolvedScopedSchool)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100 cursor-pointer"
            >
              <QrCode className="h-4 w-4 text-teal-700" />
              {lang === 'ar' ? 'رابط و QR المدرسة' : 'School App Link & QR'}
            </button>
          )}
          <button
            type="button"
            onClick={() => exportClassDashboardExcel(classroomFilteredBase, currentUser.school_name)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            {lang === 'ar' ? 'إكسل' : 'Excel'}
          </button>
          <button
            type="button"
            onClick={() => exportClassDashboardPDF(classroomFilteredBase, currentUser.full_name, currentUser.school_name)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <FileText className="h-4 w-4 text-rose-600" />
            PDF
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">
            {hasClassroomFilters
              ? lang === 'ar'
                ? `الطلاب المطابقون (${classroomFilteredBase.length} من ${students.length})`
                : `Matching Students (${classroomFilteredBase.length} of ${students.length})`
              : lang === 'ar' ? 'الطلاب' : 'Students'}
          </p>
          <p className="mt-1 font-mono-num text-2xl font-bold text-slate-900">{classroomFilteredBase.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{lang === 'ar' ? 'متوسط النقاط' : 'Average Score'}</p>
          <p className="mt-1 font-mono-num text-2xl font-bold text-blue-700">
            {avgScore} {lang === 'ar' ? 'نقطة' : 'pts'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{lang === 'ar' ? 'أعلى مجموع' : 'Top Score'}</p>
          <p className="mt-1 font-mono-num text-2xl font-bold text-amber-600">
            {rankedStudents[0]?.score || 0} {lang === 'ar' ? 'نقطة' : 'pts'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Collapsible Setup & Enrollment Tools */}
        {canAdd && (
        <div className="space-y-3.5 min-w-0 lg:col-span-4">
          <CollapsibleSection
            title={lang === 'ar' ? 'تخصيص الصفوف والمراحل الدراسية' : 'Customize Year Groups'}
            meta={String(yearGroups.length)}
            icon={<Settings className="h-4 w-4" />}
            compact
            defaultOpen={false}
            bodyClassName="space-y-3"
          >
            <p className="text-xs text-slate-500 break-words">
              {lang === 'ar'
                ? 'اختر نظام المدرسة لتطبيق الصفوف تلقائياً، أو أضف وأعد تسمية الصفوف يدوياً.'
                : 'Choose your school curriculum system to apply Year Groups automatically, or add and rename them individually.'}
            </p>
            {!readOnly && (
              <div className="rounded-xl border border-teal-200/80 bg-teal-50/40 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-800">
                    {lang === 'ar' ? 'نظام المدرسة الدراسي' : 'School Curriculum System'}
                  </span>
                  {activeSchoolPresetId && (
                    <span className="rounded-md bg-white border border-teal-200 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">
                      {lang === 'ar'
                        ? YEAR_GROUP_PRESETS[activeSchoolPresetId].shortAr
                        : YEAR_GROUP_PRESETS[activeSchoolPresetId].shortEn}
                    </span>
                  )}
                </div>
                {renderCurriculumSelector({
                  system: ygSystem,
                  setSystem: setYgSystem,
                  americanStyle: ygAmericanStyle,
                  setAmericanStyle: setYgAmericanStyle,
                  nationalSecStyle: ygNationalSecStyle,
                  setNationalSecStyle: setYgNationalSecStyle,
                  presetId: selectedYgPresetId,
                  compact: true,
                })}
                <button
                  type="button"
                  disabled={applyingYgPreset}
                  onClick={() => void handleApplyYearGroupPreset()}
                  className="w-full rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  {applyingYgPreset
                    ? lang === 'ar' ? 'جارٍ التطبيق…' : 'Applying System…'
                    : lang === 'ar' ? 'تطبيق نظام الصفوف المحدد' : 'Apply Selected Year Groups'}
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                dir="auto"
                placeholder={lang === 'ar' ? 'صف جديد (مثال: الصف الخامس)' : 'New Year Group (e.g. Grade 5, Year 7)'}
                value={customYgName}
                onChange={(e) => setCustomYgName(e.target.value)}
                className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={!customYgName.trim()}
                onClick={async () => {
                  try {
                    await apiRequest('/api/year-groups', {
                      method: 'POST',
                      body: JSON.stringify({ name: customYgName.trim() }),
                    });
                    setCustomYgName('');
                    onNotify(lang === 'ar' ? 'تمت إضافة الصف الدراسي.' : 'Year Group added!', 'success');
                    await onRefresh();
                  } catch (err: any) {
                    onNotify(err.message, 'error');
                  }
                }}
                className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
              >
                {lang === 'ar' ? 'إضافة' : 'Add'}
              </button>
            </div>
            <div className="max-h-48 space-y-1.5 overflow-y-auto">
              {yearGroups.map((yg) => (
                <div key={yg.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs">
                  {editingYgId === yg.id && !readOnly ? (
                    <div className="flex flex-1 min-w-0 items-center gap-1.5">
                      <input
                        type="text"
                        dir="auto"
                        value={editingYgName}
                        onChange={(e) => setEditingYgName(e.target.value)}
                        className="flex-1 min-w-0 rounded border border-teal-400 bg-white px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/year-groups/${yg.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ name: editingYgName }),
                            });
                            setEditingYgId(null);
                            onNotify(lang === 'ar' ? 'تم تعديل اسم الصف.' : 'Year Group renamed across workspace.', 'success');
                            await onRefresh();
                          } catch (err: any) {
                            onNotify(err.message, 'error');
                          }
                        }}
                        className="font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        {lang === 'ar' ? 'حفظ' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingYgId(null)}
                        className="text-slate-500 hover:underline cursor-pointer"
                      >
                        {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="font-semibold text-slate-800 truncate">{yg.name}</span>
                      {!readOnly && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingYgId(yg.id);
                              setEditingYgName(yg.name);
                            }}
                            className="inline-flex items-center gap-1 text-slate-600 hover:text-teal-700 cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" /> {lang === 'ar' ? 'تعديل' : 'Rename'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/year-groups/${yg.id}`, { method: 'DELETE' });
                              onNotify(lang === 'ar' ? 'تم حذف الصف الدراسي.' : 'Year Group removed.', 'info');
                              await onRefresh();
                            }}
                            className="text-rose-600 hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'حذف' : 'Delete'}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          </CollapsibleSection>

          <CollapsibleSection
            title={lang === 'ar' ? 'إنشاء وإدارة الفصول' : 'Create & Manage Classes'}
            meta={String(classes.length)}
            icon={<Users className="h-4 w-4" />}
            tone="teal"
            compact
            defaultOpen={false}
          >
          <form onSubmit={handleCreateClass} className="space-y-3">
            <input
              type="text"
              required
              placeholder={lang === 'ar' ? 'اسم الفصل (مثال: الصف الخامس أ)' : 'Class Name (e.g. Stage 5 Maths)'}
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={classYearGroup}
              onChange={(e) => setClassYearGroup(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">{lang === 'ar' ? 'اختر الصف الدراسي (أو استخدم المرحلة أدناه)' : 'Select Year Group (or use stage below)'}</option>
              {yearGroupOptions.map((yg) => (
                <option key={yg} value={yg}>
                  {yg}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder={lang === 'ar' ? 'المرحلة' : 'Stage'}
              value={classStage}
              onChange={(e) => setClassStage(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {isOwnerOrAdmin && !readOnly && (
              <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                {subjects.length > 0 && (
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700">
                        {lang === 'ar' ? `المواد الدراسية (${classSubjectIds.length})` : `Class Subjects (${classSubjectIds.length})`}
                      </span>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setClassSubjectIds(subjects.map((s) => s.id))}
                          className="font-semibold text-teal-700 hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'الكل' : 'All'}
                        </button>
                        {classSubjectIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setClassSubjectIds([])}
                            className="font-semibold text-slate-500 hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'مسح' : 'Clear'}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {subjects.map((sub) => {
                        const checked = classSubjectIds.includes(sub.id);
                        return (
                          <label
                            key={sub.id}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] cursor-pointer transition ${
                              checked
                                ? 'border-teal-500 bg-teal-50 text-teal-900 font-semibold'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setClassSubjectIds((prev) =>
                                  checked ? prev.filter((id) => id !== sub.id) : [...prev, sub.id],
                                )
                              }
                            />
                            <span>
                              {sub.icon} {sub.name}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(() => {
                  const scopedTeachers = teachers.filter((t) => !newSchoolId || t.school_id === newSchoolId);
                  if (scopedTeachers.length === 0) return null;
                  return (
                    <div>
                      <span className="mb-1 block text-xs font-semibold text-slate-700">
                        {lang === 'ar' ? `المعلمون المعيّنون (${classTeacherIds.length})` : `Assigned Teachers (${classTeacherIds.length})`}
                      </span>
                      <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
                        {scopedTeachers.map((t) => {
                          const checked = classTeacherIds.includes(t.id);
                          return (
                            <label
                              key={t.id}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] cursor-pointer transition ${
                                checked
                                  ? 'border-blue-500 bg-blue-50 text-blue-900 font-semibold'
                                  : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setClassTeacherIds((prev) =>
                                    checked ? prev.filter((id) => id !== t.id) : [...prev, t.id],
                                  )
                                }
                              />
                              <span>{t.full_name}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              {lang === 'ar' ? 'إضافة فصل' : 'Add Class'}
            </button>
            <div className="space-y-2 pt-2">
              {classes.map((c) => {
                const classTeacherSet = new Set(
                  Array.isArray(c.teacher_ids) && c.teacher_ids.length > 0
                    ? c.teacher_ids
                    : c.teacher_id
                      ? [c.teacher_id]
                      : [],
                );
                const assignedTeachers = teachers.filter((t) => classTeacherSet.has(t.id));
                const assignedSubjects = subjects.filter((sub) => (c.subject_ids || []).includes(sub.id));
                const classStudentCount = students.filter((st) => st.class_id === c.id).length;

                return (
                  <div key={c.id} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 truncate">
                        {c.name}
                        {(c.year_group || c.stage) ? ` · ${c.year_group || c.stage}` : ''}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                          {lang === 'ar' ? `${classStudentCount} طالب` : `${classStudentCount} students`}
                        </span>
                        {isOwnerOrAdmin && !readOnly && (
                          <button
                            type="button"
                            onClick={() => openManageClassModal(c)}
                            className="inline-flex items-center gap-1 rounded border border-teal-300 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                          >
                            <Users className="h-3 w-3" />
                            {lang === 'ar' ? 'إدارة' : 'Manage'}
                          </button>
                        )}
                        {!isOwnerOrAdmin && canAssignTeachers && !readOnly && (
                          <button
                            type="button"
                            onClick={() => openAssignTeacherModal(undefined, c.id)}
                            className="inline-flex items-center gap-1 rounded border border-blue-300 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                          >
                            <UserCheck className="h-3 w-3" />
                            {lang === 'ar' ? 'تعيين معلمين' : 'Assign Teachers'}
                          </button>
                        )}
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/classes/${c.id}`, { method: 'DELETE' });
                              await onRefresh();
                            }}
                            className="text-rose-600 hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'حذف' : 'Delete'}
                          </button>
                        )}
                      </div>
                    </div>
                    {(assignedTeachers.length > 0 || assignedSubjects.length > 0) && (
                      <div className="flex flex-wrap gap-1.5 text-[10px]">
                        {assignedTeachers.map((t) => (
                          <span key={t.id} className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 font-medium text-blue-800">
                            {t.full_name}
                          </span>
                        ))}
                        {assignedSubjects.map((sub) => (
                          <span key={sub.id} className="rounded bg-teal-50 border border-teal-200 px-1.5 py-0.5 font-medium text-teal-800">
                            {sub.icon} {sub.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </form>
          </CollapsibleSection>

          {/* Excel / PDF Student Bulk Import */}
          <CollapsibleSection
            title={lang === 'ar' ? 'استيراد الطلاب من ملف إكسل أو PDF' : 'Import Students (Excel / PDF)'}
            icon={<FileSpreadsheet className="h-4 w-4" />}
            tone="emerald"
            compact
            defaultOpen={false}
            bodyClassName="space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="flex-1 min-w-[min(100%,180px)] text-xs text-slate-500 break-words">
                {lang === 'ar'
                  ? `ارفع ملف (.xlsx / .xls / .csv / .pdf) بأسماء الطلاب وسيتم إنشاء أسماء المستخدمين بصيغة name.surname@${getSchoolInitials(getCardsBranding().schoolName)}.com تلقائياً.`
                  : `Upload a .xlsx, .xls, .csv, or .pdf roster. Auto-generate creates name.surname@${getSchoolInitials(getCardsBranding().schoolName)}.com logins & passwords.`}
              </p>
              <button
                type="button"
                onClick={downloadStudentExcelTemplate}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-teal-600" />
                {lang === 'ar' ? 'نموذج إكسل' : 'Template'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={excelDefaultClassId}
                onChange={(e) => setExcelDefaultClassId(e.target.value)}
                aria-label="Default class for imported students"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">
                  {lang === 'ar' ? 'الفصل الافتراضي (إذا كان فارغاً)' : 'Default Class (if blank in sheet)'}
                </option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={excelDefaultYearGroup}
                onChange={(e) => setExcelDefaultYearGroup(e.target.value)}
                aria-label="Default year group for imported students"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">
                  {lang === 'ar' ? 'المرحلة الافتراضية (إذا كانت فارغة)' : 'Default Year Group (if blank)'}
                </option>
                {yearGroupOptions.map((yg) => (
                  <option key={yg} value={yg}>
                    {yg}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-teal-200 bg-teal-50/50 px-3 py-2.5 cursor-pointer hover:bg-teal-50">
              <input
                type="checkbox"
                checked={excelAutoGenerateCredentials}
                onChange={(e) => setExcelAutoGenerateCredentials(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-teal-400 text-teal-700 focus:ring-teal-600 cursor-pointer shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-teal-950">
                  <Sparkles className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                  {lang === 'ar'
                    ? `إنشاء اسم المستخدم (name.surname@${getSchoolInitials(getCardsBranding().schoolName)}.com) وكلمة المرور تلقائياً`
                    : `Auto-generate name.surname@${getSchoolInitials(getCardsBranding().schoolName)}.com usernames & passwords`}
                </div>
                <p className="mt-0.5 text-[11px] text-teal-800/80 break-words">
                  {lang === 'ar'
                    ? 'عند التفعيل، يقوم النظام بإنشاء اسم مستخدم بصيغة اختصار المدرسة وكلمة مرور فريدة لأي طالب، مع إمكانية تنزيل جدول إكسل أو بطاقات PDF فوراً.'
                    : `When enabled, the platform creates a unique name.surname@${getSchoolInitials(getCardsBranding().schoolName)}.com username & password for every student, ready to download as Excel or Login Cards PDF.`}
                </p>
              </div>
            </label>

            <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-teal-400 bg-teal-50/40 px-3 py-3 text-xs font-semibold text-teal-900 hover:bg-teal-50 cursor-pointer">
              <Upload className="h-4 w-4 text-teal-700 shrink-0" />
              <span className="truncate">
                {excelFileName
                  ? lang === 'ar'
                    ? `تم اختيار: ${excelFileName}`
                    : `Selected: ${excelFileName}`
                  : lang === 'ar'
                    ? 'اختر ملف إكسل أو CSV أو PDF (.xlsx, .xls, .csv, .pdf)'
                    : 'Choose Excel / CSV / PDF File (.xlsx, .xls, .csv, .pdf)'}
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  e.target.value = '';
                  void handleExcelFileChange(f);
                }}
              />
            </label>

            {excelParseError && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {excelParseError}
              </p>
            )}

            {excelRows.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900 tabular-nums">
                    {lang === 'ar'
                      ? `معاينة (${excelRows.length} طالب)`
                      : `Preview (${excelRows.length} student${excelRows.length === 1 ? '' : 's'})`}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setExcelRows([]);
                      setExcelFileName('');
                      setExcelParseError('');
                    }}
                    className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                  >
                    {lang === 'ar' ? 'مسح' : 'Clear'}
                  </button>
                </div>

                <div className="max-h-60 space-y-2 overflow-y-auto pe-0.5">
                  {excelRows.map((row, idx) => (
                    <div
                      key={row.localId}
                      className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          dir="auto"
                          value={row.full_name}
                          onChange={(e) =>
                            setExcelRows((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, full_name: e.target.value } : item)),
                            )
                          }
                          placeholder={lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                          className="flex-1 min-w-0 rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setExcelRows((prev) => prev.filter((item) => item.localId !== row.localId))
                          }
                          className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                          aria-label={`Remove row ${idx + 1}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <select
                          value={row.gender}
                          onChange={(e) =>
                            setExcelRows((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, gender: e.target.value as '' | 'male' | 'female' }
                                  : item,
                              ),
                            )
                          }
                          aria-label={lang === 'ar' ? 'جنس الطالب' : 'Student Gender'}
                          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                        >
                          <option value="">{lang === 'ar' ? 'الجنس (تلقائي)' : 'Gender (auto)'}</option>
                          <option value="male">{lang === 'ar' ? 'ذكر / ولد' : 'Boy / Male'}</option>
                          <option value="female">{lang === 'ar' ? 'أنثى / بنت' : 'Girl / Female'}</option>
                        </select>
                        <select
                          value={row.class_id}
                          onChange={(e) =>
                            setExcelRows((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, class_id: e.target.value, class_name: '' } : item,
                              ),
                            )
                          }
                          className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                        >
                          <option value="">
                            {excelDefaultClassId
                              ? `${lang === 'ar' ? 'الافتراضي:' : 'Use Default:'} ${classes.find((c) => c.id === excelDefaultClassId)?.name || 'Selected'}`
                              : row.class_name
                                ? `${lang === 'ar' ? 'غير مطابق:' : 'Unmatched:'} ${row.class_name}`
                                : lang === 'ar'
                                  ? 'بدون فصل'
                                  : 'No Class (Unassigned)'}
                          </option>
                          {classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          dir="auto"
                          value={row.year_group}
                          onChange={(e) =>
                            setExcelRows((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, year_group: e.target.value } : item)),
                            )
                          }
                          placeholder={lang === 'ar' ? 'المرحلة (اختياري)' : 'Year Group (optional)'}
                          className="w-full rounded border border-slate-200 px-2 py-1 text-[11px]"
                        />
                      </div>
                      <p className="text-[11px] font-medium text-slate-500">
                        {row.username && row.password ? (
                          <span className="text-emerald-700">
                            {lang === 'ar' ? `بيانات الدخول من الملف: ${row.username}` : `Login included: ${row.username}`}
                          </span>
                        ) : excelAutoGenerateCredentials ? (
                          <span className="text-teal-700">
                            {lang === 'ar'
                              ? 'سيتم إنشاء اسم المستخدم وكلمة المرور تلقائياً عند الاستيراد'
                              : 'Username & password will be auto-generated on import'}
                          </span>
                        ) : (
                          <span className="text-amber-700">
                            {lang === 'ar'
                              ? 'ستُضاف بيانات الدخول يدوياً بعد الاستيراد'
                              : 'Username & password will be added afterwards'}
                          </span>
                        )}
                      </p>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={importingExcel || excelRows.length === 0}
                  onClick={handleImportExcelStudents}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {importingExcel
                    ? lang === 'ar'
                      ? 'جارٍ استيراد الطلاب…'
                      : 'Importing Students…'
                    : lang === 'ar'
                      ? `استيراد ${excelRows.length} طالب`
                      : `Import ${excelRows.length} Student${excelRows.length === 1 ? '' : 's'}`}
                </button>
              </div>
            )}

            {excelGeneratedCreds.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-emerald-300 bg-emerald-50/70 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-emerald-950">
                      {lang === 'ar'
                        ? `تم إنشاء بيانات الدخول (${excelGeneratedCreds.length} طالب)`
                        : `Generated Student Logins (${excelGeneratedCreds.length})`}
                    </p>
                    <p className="mt-0.5 text-[11px] text-emerald-800">
                      {lang === 'ar'
                        ? 'احفظ أو نزّل هذا الجدول الآن — كلمات المرور المشفرة لا تظهر مرة أخرى بعد الإغلاق.'
                        : 'Save or download this sheet now — passwords are encrypted once stored.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={copyAllGeneratedCredentials}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                    >
                      {copiedGeneratedCreds ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {lang === 'ar' ? (copiedGeneratedCreds ? 'تم النسخ' : 'نسخ الكل') : copiedGeneratedCreds ? 'Copied' : 'Copy All'}
                    </button>
                    <button
                      type="button"
                      onClick={downloadGeneratedCredentialsExcel}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      {lang === 'ar' ? 'تنزيل إكسل' : 'Download Excel'}
                    </button>
                    <button
                      type="button"
                      disabled={generatingCardsPdf}
                      onClick={() => void handleDownloadGeneratedCardsPdf()}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0F2942] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0F5257] disabled:opacity-50 cursor-pointer"
                    >
                      <QrCode className="h-3 w-3 text-amber-300" />
                      {generatingCardsPdf
                        ? lang === 'ar'
                          ? 'جارٍ التحضير…'
                          : 'Preparing…'
                        : lang === 'ar'
                          ? 'بطاقات PDF (QR)'
                          : 'Cards PDF (QR)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExcelGeneratedCreds([])}
                      className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-200/60 cursor-pointer"
                      aria-label="Dismiss generated credentials"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="max-h-52 overflow-auto rounded-lg border border-emerald-200 bg-white">
                  <table className="w-full min-w-[420px] text-start text-[11px]">
                    <thead className="sticky top-0 bg-emerald-50 text-emerald-900 font-bold">
                      <tr>
                        <th className="px-2.5 py-1.5 text-start whitespace-nowrap">{lang === 'ar' ? 'الاسم' : 'Name'}</th>
                        <th className="px-2.5 py-1.5 text-start whitespace-nowrap">{lang === 'ar' ? 'اسم المستخدم' : 'Username'}</th>
                        <th className="px-2.5 py-1.5 text-start whitespace-nowrap">{lang === 'ar' ? 'كلمة المرور' : 'Password'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-100">
                      {excelGeneratedCreds.map((item) => (
                        <tr key={item.user_id} className="hover:bg-emerald-50/40">
                          <td dir="auto" className="px-2.5 py-1.5 font-semibold text-slate-900">
                            {item.full_name}
                          </td>
                          <td dir="ltr" className="px-2.5 py-1.5 font-mono font-semibold text-teal-800">
                            {item.username}
                          </td>
                          <td dir="ltr" className="px-2.5 py-1.5 font-mono font-bold text-slate-900">
                            {item.password}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </CollapsibleSection>

          <CollapsibleSection
            title={lang === 'ar' ? 'تسجيل طالب أو ولي أمر أو معلم' : 'Register Student or Parent'}
            icon={<UserPlus className="h-4 w-4" />}
            tone="indigo"
            compact
            defaultOpen={false}
          >
          <form onSubmit={handleRegisterUser} className="space-y-3">
            <select
              value={effectiveClassroomRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="student">{lang === 'ar' ? 'طالب' : 'Student'}</option>
              <option value="parent">{lang === 'ar' ? 'ولي أمر' : 'Parent'}</option>
              {(currentUser.role === 'admin' || currentUser.role === 'owner') && (
                <option value="teacher">{lang === 'ar' ? 'معلم' : 'Teacher'}</option>
              )}
            </select>
            <input
              type="text"
              dir="auto"
              required
              placeholder={lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {effectiveClassroomRole === 'student' ? (
              <>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    dir="ltr"
                    required
                    placeholder={
                      lang === 'ar'
                        ? `اسم المستخدم (مثال: amina.hassan@${getSchoolInitials(getCardsBranding().schoolName)}.com)`
                        : `Username (e.g. amina.hassan@${getSchoolInitials(getCardsBranding().schoolName)}.com)`
                    }
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  {newName.trim() && (
                    <button
                      type="button"
                      onClick={() => setNewUsername(suggestUsernameFromName(newName))}
                      className="shrink-0 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-2 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer whitespace-nowrap"
                    >
                      {lang === 'ar' ? 'اقتراح' : 'Suggest'}
                    </button>
                  )}
                </div>
                <select
                  value={newStudentGender}
                  onChange={(e) => setNewStudentGender(e.target.value as '' | 'male' | 'female')}
                  required
                  aria-label={lang === 'ar' ? 'جنس الطالب' : 'Student Gender'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">
                    {lang === 'ar' ? 'اختر الجنس (مطلوب للتقارير الذكية)' : 'Select Gender (required for AI reports)'}
                  </option>
                  <option value="male">{lang === 'ar' ? 'ولد / ذكر' : 'Boy / Male'}</option>
                  <option value="female">{lang === 'ar' ? 'بنت / أنثى' : 'Girl / Female'}</option>
                </select>
                <select
                  value={newClassId}
                  onChange={(e) => setNewClassId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">{lang === 'ar' ? 'تعيين فصل (اختياري)' : 'Assign Class (optional)'}</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newYearGroup}
                  onChange={(e) => setNewYearGroup(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">{lang === 'ar' ? 'تعيين الصف الدراسي (اختياري)' : 'Assign Year Group (inherits class if empty)'}</option>
                  {yearGroupOptions.map((yg) => (
                    <option key={yg} value={yg}>
                      {yg}
                    </option>
                  ))}
                </select>
                {canAssignTeachers && (
                  <select
                    value={newStudentTeacherId}
                    onChange={(e) => setNewStudentTeacherId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">{lang === 'ar' ? 'تعيين معلم (اختياري)' : 'Assign Teacher (defaults to creator)'}</option>
                    {assignableTeachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.full_name}
                      </option>
                    ))}
                  </select>
                )}
              </>
            ) : (
              <>
                <input
                  type="email"
                  dir="ltr"
                  required
                  placeholder={lang === 'ar' ? 'البريد الإلكتروني' : 'Email'}
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {effectiveClassroomRole === 'parent' && (
                  <input
                    type="text"
                    dir="ltr"
                    placeholder={lang === 'ar' ? 'اسم مستخدم الطالب للربط' : "Child's Student Username"}
                    value={newParentChildUsername}
                    onChange={(e) => setNewParentChildUsername(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                )}
              </>
            )}
            <input
              type="password"
              dir="ltr"
              required
              minLength={6}
              placeholder={lang === 'ar' ? 'كلمة المرور (6 أحرف على الأقل)' : 'Password (min 6)'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {effectiveClassroomRole === 'teacher' && subjects.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-700">
                    {lang === 'ar'
                      ? `المواد (${newTeacherSubjectIds.length} مختارة)`
                      : `Subject(s) (${newTeacherSubjectIds.length} selected)`}
                  </p>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setSubjectAssignmentMode('single');
                        setNewTeacherSubjectIds((prev) => (prev.length > 0 ? [prev[0]] : []));
                      }}
                      className={`rounded-md px-2 py-0.5 transition cursor-pointer ${
                        subjectAssignmentMode === 'single'
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {lang === 'ar' ? 'واحدة' : 'One'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubjectAssignmentMode('multiple')}
                      className={`rounded-md px-2 py-0.5 transition cursor-pointer ${
                        subjectAssignmentMode === 'multiple'
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {lang === 'ar' ? 'متعددة' : 'Multiple'}
                    </button>
                  </div>
                </div>
                {subjectAssignmentMode === 'single' ? (
                  <select
                    value={newTeacherSubjectIds[0] || ''}
                    onChange={(e) =>
                      setNewTeacherSubjectIds(e.target.value ? [e.target.value] : [])
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">{lang === 'ar' ? 'اختر مادة واحدة (اختياري)…' : 'Select 1 subject (optional)…'}</option>
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.icon} {sub.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex flex-wrap gap-2.5">
                    {subjects.map((sub) => {
                      const checked = newTeacherSubjectIds.includes(sub.id);
                      return (
                        <label key={sub.id} className="inline-flex items-center gap-1.5 text-xs text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewTeacherSubjectIds((prev) =>
                                checked ? prev.filter((id) => id !== sub.id) : [...prev, sub.id],
                              )
                            }
                          />
                          <span>
                            {sub.icon} {sub.name}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            <button
              type="submit"
              disabled={creatingUser}
              className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {creatingUser
                ? lang === 'ar' ? 'جارٍ الإنشاء…' : 'Creating…'
                : lang === 'ar' ? 'إنشاء الحساب' : `Create ${effectiveClassroomRole}`}
            </button>
          </form>
          </CollapsibleSection>
        </div>
        )}

        {/* Right: Class Dashboard Table */}
        <div className={`rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 ${canAdd ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
          <div className="mb-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  {lang === 'ar' ? `قائمة الفصل والترتيب (${rankedStudents.length})` : `Class Roster & Rankings (${rankedStudents.length})`}
                </h3>
                {pendingLoginCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setClassroomFilterLoginStatus((prev) => (prev === 'pending' ? 'all' : 'pending'))
                    }
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer tabular-nums ${
                      classroomFilterLoginStatus === 'pending'
                        ? 'border-amber-600 bg-amber-600 text-white'
                        : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    {lang === 'ar'
                      ? `${pendingLoginCount} بانتظار بيانات الدخول`
                      : `${pendingLoginCount} Pending Login${pendingLoginCount === 1 ? '' : 's'}`}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!readOnly && (students.length > 0 || classes.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      const activeCls =
                        classroomFilterClassId !== 'all' && classroomFilterClassId !== '__unassigned__'
                          ? classroomFilterClassId
                          : '';
                      setDeductScope(activeCls ? 'class' : 'student');
                      setDeductClassId(activeCls || classes[0]?.id || '');
                      setDeductStudentId(rankedStudents[0]?.id || students[0]?.id || '');
                      setDeductPoints('10');
                      setDeductReason('');
                      setDeductModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                  >
                    <MinusCircle className="h-3.5 w-3.5" />
                    {lang === 'ar' ? 'خصم نقاط' : 'Deduct Points'}
                  </button>
                )}
                {!readOnly && canAssignTeachers && (
                  <button
                    type="button"
                    onClick={() => openAssignTeacherModal()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    {lang === 'ar' ? 'تعيين معلمين' : 'Assign Teachers'}
                  </button>
                )}
                {rankedStudents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCardsPdfResetMissingPasswords(false);
                      setCardsPdfModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2942] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F5257] cursor-pointer whitespace-nowrap"
                  >
                    <QrCode className="h-3.5 w-3.5 text-amber-300" />
                    {lang === 'ar' ? 'بطاقات الطلاب PDF (QR)' : 'Student Cards PDF (QR)'}
                  </button>
                )}
                {hasClassroomFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setClassroomFilterClassId('all');
                      setClassroomFilterYearGroup('all');
                      setClassroomFilterLoginStatus('all');
                      setSearch('');
                    }}
                    className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    {lang === 'ar' ? 'مسح الفلاتر' : 'Reset Filters'}
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
              <select
                value={classroomFilterYearGroup}
                onChange={(e) => setClassroomFilterYearGroup(e.target.value)}
                aria-label="Filter by Year Group"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
              >
                <option value="all">{lang === 'ar' ? 'كل الصفوف الدراسية' : 'All Year Groups'}</option>
                {Array.from(
                  new Set([
                    ...yearGroupOptions,
                    ...students.map((s) => resolveStudentYearGroup(s)).filter(Boolean),
                  ]),
                ).map((yg) => (
                  <option key={yg} value={yg}>
                    {yg}
                  </option>
                ))}
              </select>
              <select
                value={classroomFilterClassId}
                onChange={(e) => setClassroomFilterClassId(e.target.value)}
                aria-label="Filter by Class"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
              >
                <option value="all">{lang === 'ar' ? 'كل الفصول' : 'All Classes'}</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="__unassigned__">{lang === 'ar' ? 'بدون فصل' : 'No Class Assigned'}</option>
              </select>
              <select
                value={classroomFilterLoginStatus}
                onChange={(e) => setClassroomFilterLoginStatus(e.target.value as 'all' | 'pending' | 'ready')}
                aria-label="Filter by Login Status"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
              >
                <option value="all">{lang === 'ar' ? 'كل حالات الدخول' : 'All Login Statuses'}</option>
                <option value="pending">
                  {lang === 'ar' ? `يحتاج بيانات دخول (${pendingLoginCount})` : `Needs Username / Password (${pendingLoginCount})`}
                </option>
                <option value="ready">{lang === 'ar' ? 'بيانات الدخول جاهزة' : 'Login Set'}</option>
              </select>
              <input
                type="search"
                dir="auto"
                placeholder={lang === 'ar' ? 'ابحث عن طالب…' : 'Search student…'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الترتيب' : 'Rank'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الفصل' : 'Class'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'الصف الدراسي' : 'Year Group'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'المعلم' : 'Teacher'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'المواد' : 'Subjects'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'المحلول' : 'Solved'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'النقاط' : 'Score'}</th>
                  <th className="px-3 py-2 text-end whitespace-nowrap">{lang === 'ar' ? 'إجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rankedStudents.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-3 py-8 text-center text-sm text-slate-500">
                      {lang === 'ar' ? 'لا يوجد طلاب يطابقون هذه التصفية.' : 'No students match this view yet.'}
                    </td>
                  </tr>
                ) : (
                  rankedStudents.map((s) => {
                    const isCredPending = Boolean(s.credentials_pending || !s.username);
                    const studentCls = classes.find((c) => c.id === s.class_id);
                    const customSubjectIds = Array.isArray(s.subject_ids) ? s.subject_ids : [];
                    const hasCustomSubjects = customSubjectIds.length > 0;
                    const effectiveSubjectIds = hasCustomSubjects
                      ? customSubjectIds
                      : Array.isArray(studentCls?.subject_ids)
                        ? studentCls!.subject_ids!
                        : [];
                    const effectiveSubjects = subjects.filter((sub) => effectiveSubjectIds.includes(sub.id));
                    return (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-mono-num font-bold whitespace-nowrap">
                        #{s.rank}
                        {s.tied && (
                          <span className="ms-1 text-xs font-normal text-amber-700">
                            {lang === 'ar' ? '(متعادل)' : '(tied)'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-900 min-w-[180px] max-w-[230px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="shrink-0">
                            <UserAvatar name={s.full_name} avatarUrl={s.avatar_url} size="sm" />
                          </div>
                          <div className="min-w-0">
                            <span className="block truncate">{s.full_name}</span>
                            {isCredPending ? (
                              <span className="block truncate text-xs font-semibold text-amber-700">
                                {lang === 'ar' ? 'بانتظار اسم المستخدم وكلمة المرور' : 'Username & password pending'}
                              </span>
                            ) : (
                              <span className="block truncate text-xs text-slate-400">
                                {s.username}
                                {!hideSubscriptionUi && s.subscription_waived ? (
                                  <span className="ms-1.5 text-[10px] font-semibold text-emerald-700">
                                    ·{' '}
                                    {s.waiver_expires_at
                                      ? lang === 'ar'
                                        ? `معفى حتى ${new Date(s.waiver_expires_at).toLocaleDateString()}`
                                        : `Waived to ${new Date(s.waiver_expires_at).toLocaleDateString()}`
                                      : lang === 'ar'
                                        ? 'معفى من الرسوم'
                                        : 'Fee Waived'}
                                  </span>
                                ) : !hideSubscriptionUi && s.redeemed_promo_code ? (
                                  <span className="ms-1.5 text-[10px] font-semibold text-teal-700">
                                    · {lang === 'ar' ? `هدية: ${s.redeemed_promo_code}` : `Gift: ${s.redeemed_promo_code}`}
                                  </span>
                                ) : null}
                              </span>
                            )}
                            {readOnly ? (
                              s.gender ? (
                                <span className="mt-0.5 block text-[10px] font-medium text-slate-500">
                                  {s.gender === 'male'
                                    ? lang === 'ar'
                                      ? 'ولد / ذكر'
                                      : 'Boy / Male'
                                    : lang === 'ar'
                                      ? 'بنت / أنثى'
                                      : 'Girl / Female'}
                                </span>
                              ) : null
                            ) : (
                              <select
                                value={s.gender || ''}
                                onChange={async (e) => {
                                  await apiRequest(`/api/users/${s.id}/class`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ gender: e.target.value || null }),
                                  });
                                  onNotify(
                                    lang === 'ar' ? 'تم تحديث جنس الطالب.' : 'Updated student gender.',
                                    'success',
                                  );
                                  await onRefresh();
                                }}
                                aria-label={lang === 'ar' ? 'جنس الطالب' : 'Student Gender'}
                                className="mt-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                              >
                                <option value="">{lang === 'ar' ? 'الجنس: تلقائي' : 'Gender: Auto'}</option>
                                <option value="male">{lang === 'ar' ? 'ولد / ذكر' : 'Boy / Male'}</option>
                                <option value="female">{lang === 'ar' ? 'بنت / أنثى' : 'Girl / Female'}</option>
                              </select>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {readOnly ? (
                          <span className="text-xs text-slate-600">
                            {classes.find((c) => c.id === s.class_id)?.name || (lang === 'ar' ? 'بدون فصل' : 'No Class')}
                          </span>
                        ) : (
                          <select
                            value={s.class_id || ''}
                            onChange={async (e) => {
                              await apiRequest(`/api/users/${s.id}/class`, {
                                method: 'PATCH',
                                body: JSON.stringify({ class_id: e.target.value || null }),
                              });
                              onNotify(lang === 'ar' ? 'تم تحديث فصل الطالب.' : 'Updated student class.', 'success');
                              await onRefresh();
                            }}
                            className="rounded border border-slate-200 px-2 py-1 text-xs"
                          >
                            <option value="">{lang === 'ar' ? 'بدون فصل' : 'No Class'}</option>
                            {classes.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {readOnly ? (
                          <span className="text-xs text-slate-600">{s.year_group || '—'}</span>
                        ) : (
                          <select
                            value={s.year_group || ''}
                            onChange={async (e) => {
                              await apiRequest(`/api/users/${s.id}/class`, {
                                method: 'PATCH',
                                body: JSON.stringify({ year_group: e.target.value || null }),
                              });
                              onNotify(lang === 'ar' ? 'تم تحديث الصف الدراسي للطالب.' : 'Updated student Year Group.', 'success');
                              await onRefresh();
                            }}
                            className="rounded border border-slate-200 px-2 py-1 text-xs"
                          >
                            <option value="">{lang === 'ar' ? 'غير محدد' : 'Unset'}</option>
                            {yearGroupOptions.map((yg) => (
                              <option key={yg} value={yg}>
                                {yg}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {(() => {
                          const canEditStudentTeacher =
                            !readOnly &&
                            (isOwnerOrAdmin ||
                              (canAssignTeachers &&
                                (!s.teacher_id || assignableTeacherIdSet.has(s.teacher_id))));
                          const extraTeacherIds = (s.assigned_teacher_ids || []).filter(
                            (tid) => tid && tid !== s.teacher_id,
                          );
                          return (
                            <div className="space-y-1">
                              {canEditStudentTeacher ? (
                                <select
                                  value={s.teacher_id || ''}
                                  onChange={async (e) => {
                                    await apiRequest(`/api/users/${s.id}/class`, {
                                      method: 'PATCH',
                                      body: JSON.stringify({ teacher_id: e.target.value || null }),
                                    });
                                    onNotify(
                                      lang === 'ar' ? 'تم تحديث تعيين معلم الطالب.' : 'Updated student teacher assignment.',
                                      'success',
                                    );
                                    await onRefresh();
                                  }}
                                  className="rounded border border-slate-200 px-2 py-1 text-xs"
                                >
                                  <option value="">{lang === 'ar' ? 'غير معيّن' : 'Unassigned'}</option>
                                  {assignableTeachers.map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.full_name}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-xs text-slate-600">
                                  {users.find((u) => u.id === s.teacher_id)?.full_name ||
                                    (lang === 'ar' ? 'معيّن' : 'Assigned')}
                                </span>
                              )}
                              {extraTeacherIds.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {extraTeacherIds.map((tid) => {
                                    const tName = users.find((u) => u.id === tid)?.full_name;
                                    if (!tName) return null;
                                    return (
                                      <span
                                        key={tid}
                                        className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-medium text-blue-800"
                                      >
                                        +{tName}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5 max-w-[200px]">
                          {effectiveSubjects.length > 0 ? (
                            <span
                              title={effectiveSubjects.map((sub) => sub.name).join(', ')}
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                hasCustomSubjects
                                  ? 'bg-amber-50 border border-amber-300 text-amber-900'
                                  : 'bg-slate-100 border border-slate-200 text-slate-700'
                              }`}
                            >
                              {hasCustomSubjects
                                ? lang === 'ar'
                                  ? `مخصص (${effectiveSubjects.length})`
                                  : `Custom (${effectiveSubjects.length})`
                                : lang === 'ar'
                                  ? `الفصل (${effectiveSubjects.length})`
                                  : `Class (${effectiveSubjects.length})`}
                              <span className="truncate max-w-[90px] font-normal">
                                · {effectiveSubjects.map((sub) => sub.icon).join(' ')}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {lang === 'ar' ? 'الكل / افتراضي' : 'All / Default'}
                            </span>
                          )}
                          {isOwnerOrAdmin && !readOnly && (
                            <button
                              type="button"
                              onClick={() => openStudentSubjectsModal(s)}
                              className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer whitespace-nowrap"
                              title={lang === 'ar' ? 'تخصيص مواد الطالب' : 'Assign subjects for this student'}
                            >
                              <BookOpen className="h-2.5 w-2.5" />
                              {lang === 'ar' ? 'تعديل' : 'Assign'}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono-num">{s.questions_solved}</td>
                      <td className="px-3 py-2.5 font-mono-num font-bold text-blue-700 whitespace-nowrap">
                        {s.score} {lang === 'ar' ? 'نقطة' : 'pts'}
                      </td>
                      <td className="px-3 py-2.5 text-end">
                        <div className="flex justify-end gap-2">
                          {isCredPending && canAdd && (
                            <button
                              type="button"
                              onClick={() => openCredentialsModal(s)}
                              className="inline-flex items-center gap-1 rounded border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer whitespace-nowrap"
                            >
                              <KeyRound className="h-3 w-3" />
                              {lang === 'ar' ? 'إضافة دخول' : 'Add Login'}
                            </button>
                          )}
                          {!isCredPending && !readOnly && (
                            <button
                              type="button"
                              onClick={() => openCredentialsModal(s)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                            >
                              <KeyRound className="h-3 w-3" />
                              {lang === 'ar' ? 'تعديل الدخول' : 'Edit Login'}
                            </button>
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeductScope('student');
                                setDeductStudentId(s.id);
                                setDeductClassId(s.class_id || classes[0]?.id || '');
                                setDeductPoints('10');
                                setDeductReason('');
                                setDeductModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                              title={lang === 'ar' ? 'خصم نقاط من هذا الطالب' : 'Deduct points from this student'}
                            >
                              <MinusCircle className="h-3 w-3" />
                              {lang === 'ar' ? 'خصم' : 'Deduct'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenInboxWith(s.id)}
                            className="rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {readOnly
                              ? lang === 'ar' ? 'عرض الرسائل' : 'View Messages'
                              : lang === 'ar' ? 'مراسلة' : 'Message'}
                          </button>
                          {!hideSubscriptionUi && isOwner && !readOnly && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/users/${s.id}/waive`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ waived: !s.subscription_waived }),
                                });
                                onNotify(
                                  s.subscription_waived
                                    ? lang === 'ar'
                                      ? 'تم إلغاء إعفاء الرسوم للطالب.'
                                      : 'Student fee waiver revoked.'
                                    : lang === 'ar'
                                      ? 'تم إعفاء الطالب من الرسوم.'
                                      : 'Fee waived for this student.',
                                  'success',
                                );
                                await onRefresh();
                              }}
                              className="rounded border border-amber-200 px-2 py-1 text-xs font-semibold text-amber-700 hover:bg-amber-50 cursor-pointer whitespace-nowrap"
                            >
                              {s.subscription_waived
                                ? lang === 'ar' ? 'إلغاء الإعفاء' : 'Revoke Waiver'
                                : lang === 'ar' ? 'إعفاء الرسوم' : 'Waive Fee'}
                            </button>
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/users/${s.id}`, { method: 'DELETE' });
                                onNotify(
                                  lang === 'ar'
                                    ? 'تمت إزالة الطالب وتقييد بيانات دخوله.'
                                    : 'Student removed and credentials restricted.',
                                  'info',
                                );
                                await onRefresh();
                              }}
                              className="rounded border border-rose-200 px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              {lang === 'ar' ? 'حذف' : 'Delete'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {isOwnerOrAdmin && !readOnly && teachers.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0">
          <h3 className="text-base font-bold text-slate-900">
            {lang === 'ar' ? 'هيئة التدريس وتعيين المواد الدراسية' : 'Subject Staff & Teacher Assignments'}
          </h3>
          <p className="mt-0.5 mb-3 text-xs text-slate-500 break-words">
            {lang === 'ar'
              ? 'عيّن كل معلم لمادة واحدة أو عدة مواد لإدارة المواضيع وبنك الأسئلة.'
              : 'Assign each teacher or subject staff member to one or multiple subjects so they can divide those subjects into topics and manage questions.'}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'المعلم / عضو الهيئة' : 'Subject Staff'}</th>
                  <th className="px-3 py-2 whitespace-nowrap">{lang === 'ar' ? 'المواد المعينة (مادة أو عدة مواد)' : 'Assigned Subjects (One or Multiple)'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {teachers.map((t) => (
                  <tr key={t.id}>
                    <td className="px-3 py-2.5 font-medium text-slate-900">
                      {t.full_name}
                      <span className="block text-xs text-slate-400">
                        {t.staff_title || (lang === 'ar' ? 'معلم مادة' : 'Subject Staff')} · {t.email}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-3">
                          {subjects.map((sub) => {
                            const checked = (t.subject_ids || []).includes(sub.id);
                            return (
                              <label key={sub.id} className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => handleToggleTeacherSubject(t, sub.id)}
                                />
                                <span>
                                  {sub.icon} {sub.name}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="tabular-nums font-medium">
                            {lang === 'ar'
                              ? `${(t.subject_ids || []).length} مادة`
                              : (t.subject_ids || []).length === 1
                                ? '1 subject'
                                : `${(t.subject_ids || []).length} subjects`}
                          </span>
                          <span>·</span>
                          <button
                            type="button"
                            onClick={() => handleSetTeacherSubjects(t, subjects.map((s) => s.id))}
                            className="font-semibold text-teal-700 hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'الكل' : 'All'}
                          </button>
                          {(t.subject_ids || []).length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleSetTeacherSubjects(t, [])}
                              className="font-semibold text-slate-500 hover:underline cursor-pointer"
                            >
                              {lang === 'ar' ? 'مسح' : 'Clear'}
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {credStudent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => !savingCreds && setCredStudent(null)}
        >
          <form
            onSubmit={handleSaveCredentials}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 border border-teal-200">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {credStudent.credentials_pending || !credStudent.username
                      ? lang === 'ar' ? 'إضافة بيانات دخول الطالب' : 'Add Student Login'
                      : lang === 'ar' ? 'تعديل بيانات دخول الطالب' : 'Edit Student Login'}
                  </h3>
                  <p className="text-xs text-slate-500 truncate">{credStudent.full_name}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingCreds}
                onClick={() => setCredStudent(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="Close login modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor="cred-username-input" className="text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'اسم المستخدم للطالب' : 'Student Username'}
                  </label>
                  <button
                    type="button"
                    onClick={() => setCredUsername(suggestUsernameFromName(credStudent.full_name, credStudent.school_name))}
                    className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    {lang === 'ar'
                      ? `اقتراح تلقائي (name.surname@${getSchoolInitials(credStudent.school_name || getCardsBranding().schoolName)}.com)`
                      : `Suggest name.surname@${getSchoolInitials(credStudent.school_name || getCardsBranding().schoolName)}.com`}
                  </button>
                </div>
                <input
                  id="cred-username-input"
                  type="text"
                  dir="ltr"
                  required
                  minLength={3}
                  autoFocus
                  placeholder={`e.g. amina.hassan@${getSchoolInitials(credStudent.school_name || getCardsBranding().schoolName)}.com`}
                  value={credUsername}
                  onChange={(e) =>
                    setCredUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.@-]/g, ''))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono focus:border-teal-600 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  {lang === 'ar'
                    ? 'أحرف إنجليزية صغيرة، أرقام، نقطة (.)، شرطة (-)، شرطة سفلية (_) أو @.'
                    : 'Lowercase letters, numbers, dots (.), underscores (_), hyphens (-), or @.'}
                </p>
              </div>

              <div>
                <label htmlFor="cred-password-input" className="mb-1 block text-xs font-semibold text-slate-700">
                  {credStudent.credentials_pending || !credStudent.username
                    ? lang === 'ar' ? 'كلمة مرور الطالب (6 أحرف على الأقل)' : 'Student Password (min 6 characters)'
                    : lang === 'ar' ? 'كلمة مرور جديدة (اتركها فارغة للإبقاء على الحالية)' : 'New Password (leave blank to keep current password)'}
                </label>
                <div className="relative">
                  <input
                    id="cred-password-input"
                    type={credShowPassword ? 'text' : 'password'}
                    dir="ltr"
                    required={Boolean(credStudent.credentials_pending || !credStudent.username)}
                    minLength={credPassword.length > 0 || credStudent.credentials_pending || !credStudent.username ? 6 : undefined}
                    placeholder={lang === 'ar' ? '6 أحرف على الأقل' : 'Minimum 6 characters'}
                    value={credPassword}
                    onChange={(e) => setCredPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2 ps-3 pe-10 text-sm focus:border-teal-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setCredShowPassword((v) => !v)}
                    className="absolute end-2.5 top-2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={credShowPassword ? 'Hide password' : 'Show password'}
                  >
                    {credShowPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={savingCreds}
                onClick={() => setCredStudent(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingCreds}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {savingCreds
                  ? lang === 'ar' ? 'جارٍ الحفظ…' : 'Saving…'
                  : credStudent.credentials_pending || !credStudent.username
                    ? lang === 'ar' ? 'حفظ بيانات الدخول' : 'Save Login Credentials'
                    : lang === 'ar' ? 'تحديث بيانات الدخول' : 'Update Login'}
              </button>
            </div>
          </form>
        </div>
      )}
      {cardsPdfModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => !generatingCardsPdf && setCardsPdfModalOpen(false)}
        >
          <div
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0F2942] to-[#0D9488] text-amber-300">
                  <QrCode className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'ar' ? 'إنشاء بطاقات دخول الطلاب PDF' : 'Generate Student Login Cards PDF'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {lang === 'ar'
                      ? 'تتضمن كل بطاقة: الاسم، الصف، الفصل، اسم المستخدم، كلمة المرور، شعار المنصة ورمز QR.'
                      : 'Each card includes Name, Year, Class, Username, Password, Campfire theme & logo, and QR code.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={generatingCardsPdf}
                onClick={() => setCardsPdfModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="Close student cards modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(() => {
              const targetStudents = rankedStudents;
              const missingPwStudents = targetStudents.filter((s) => !sessionStudentPasswords[s.id]);
              const knownPwCount = targetStudents.length - missingPwStudents.length;

              const handleGenerateRosterCardsPdf = async () => {
                if (targetStudents.length === 0) return;
                setGeneratingCardsPdf(true);
                try {
                  let activePwMap: Record<string, string> = { ...sessionStudentPasswords };
                  const resolvedUsernames: Record<string, string> = {};

                  if (cardsPdfResetMissingPasswords && missingPwStudents.length > 0 && !readOnly) {
                    const resetRes = await apiRequest<{
                      credentials: Array<{ user_id: string; username: string; password: string }>;
                    }>('/api/users/bulk-reset-student-passwords', {
                      method: 'POST',
                      body: JSON.stringify({
                        student_ids: missingPwStudents.map((s) => s.id),
                      }),
                    });
                    (resetRes.credentials || []).forEach((item) => {
                      activePwMap[item.user_id] = item.password;
                      resolvedUsernames[item.user_id] = item.username;
                    });
                    setSessionStudentPasswords((prev) => ({ ...prev, ...activePwMap }));
                    await onRefresh();
                  }

                  const cardsPayload: StudentLoginCardItem[] = targetStudents.map((s) => {
                    const clsObj = classes.find((c) => c.id === s.class_id);
                    const resolvedYg = s.year_group || clsObj?.year_group || clsObj?.stage || '';
                    return {
                      full_name: s.full_name,
                      year_group: resolvedYg,
                      class_name: clsObj?.name || '',
                      username: resolvedUsernames[s.id] || s.username || '',
                      password: activePwMap[s.id] || '',
                    };
                  });

                  const branding = getCardsBranding();
                  const platformUrl =
                    (cardsPdfPlatformUrl || (typeof window !== 'undefined' ? window.location.origin : '')).trim() ||
                    'https://campfire.education';

                  await generateStudentCardsPdf({
                    cards: cardsPayload,
                    platformUrl,
                    schoolName: branding.schoolName,
                    schoolLogoUrl: branding.schoolLogoUrl,
                    schoolBackgroundUrl: branding.schoolBackgroundUrl,
                    schoolThemePrimary: branding.schoolThemePrimary,
                    schoolThemeSecondary: branding.schoolThemeSecondary,
                    schoolThemeAccent: branding.schoolThemeAccent,
                    lang,
                    filename: `student-login-cards-${new Date().toISOString().slice(0, 10)}.pdf`,
                  });
                  onNotify(
                    lang === 'ar'
                      ? `تم تحميل ملف PDF يحتوي على ${cardsPayload.length} بطاقة طالب.`
                      : `Downloaded PDF with ${cardsPayload.length} student login card(s).`,
                    'success',
                  );
                  setCardsPdfModalOpen(false);
                } catch (err: any) {
                  onNotify(
                    err?.message ||
                      (lang === 'ar' ? 'تعذر إنشاء ملف PDF للبطاقات.' : 'Could not generate cards PDF.'),
                    'error',
                  );
                } finally {
                  setGeneratingCardsPdf(false);
                }
              };

              return (
                <>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-700">
                        {lang === 'ar' ? 'الطلاب المشمولون (حسب الفلاتر الحالية):' : 'Students included (current filter):'}
                      </span>
                      <span className="font-bold text-slate-900 tabular-nums">{targetStudents.length}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-emerald-700 font-medium">
                        {lang === 'ar' ? 'لديهم كلمة مرور جاهزة للطباعة:' : 'Ready with printable password:'}
                      </span>
                      <span className="font-bold text-emerald-700 tabular-nums">{knownPwCount}</span>
                    </div>
                    {missingPwStudents.length > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-amber-700 font-medium">
                          {lang === 'ar' ? 'حسابات أُنشئت مسبقاً (كلمة المرور مشفرة):' : 'Previously created (encrypted password):'}
                        </span>
                        <span className="font-bold text-amber-700 tabular-nums">{missingPwStudents.length}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label htmlFor="cards-pdf-url" className="mb-1 block text-xs font-semibold text-slate-700">
                      {lang === 'ar' ? 'رابط المنصة لرمز الاستجابة السريعة (QR Code)' : 'Platform Link for QR Code'}
                    </label>
                    <input
                      id="cards-pdf-url"
                      type="url"
                      dir="ltr"
                      value={cardsPdfPlatformUrl}
                      onChange={(e) => setCardsPdfPlatformUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono focus:border-teal-600 focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      {lang === 'ar'
                        ? 'يمسح ولي الأمر رمز QR للوصول مباشرة إلى صفحة المنصة ومتابعة ابنه.'
                        : 'Parents scan this QR code to open the platform directly and follow up with their children.'}
                    </p>
                  </div>

                  {missingPwStudents.length > 0 && !readOnly && (
                    <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cardsPdfResetMissingPasswords}
                        onChange={(e) => setCardsPdfResetMissingPasswords(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-amber-400 text-teal-700 cursor-pointer shrink-0"
                      />
                      <div className="min-w-0 text-xs">
                        <span className="block font-bold text-amber-950">
                          {lang === 'ar'
                            ? `تعيين كلمات مرور جديدة تلقائياً للـ ${missingPwStudents.length} طالب لطباعتها على البطاقات`
                            : `Generate fresh passwords for the ${missingPwStudents.length} student(s) with hidden passwords`}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-amber-800">
                          {lang === 'ar'
                            ? 'كلمات المرور السابقة مشفرة لأغراض الأمان. عند التفعيل سيتم إنشاء كلمة مرور جديدة وطباعتها مباشرة على بطاقة كل طالب، أو اتركه غير محدد للإبقاء على كلمات المرور الحالية.'
                            : 'Existing passwords are encrypted for security. Enable to assign & print new passwords for these students, or leave unchecked to keep their current passwords.'}
                        </span>
                      </div>
                    </label>
                  )}

                  <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      disabled={generatingCardsPdf}
                      onClick={() => setCardsPdfModalOpen(false)}
                      className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      disabled={generatingCardsPdf || targetStudents.length === 0}
                      onClick={() => void handleGenerateRosterCardsPdf()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0F2942] to-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {generatingCardsPdf
                        ? lang === 'ar'
                          ? 'جارٍ إنشاء البطاقات…'
                          : 'Generating PDF…'
                        : lang === 'ar'
                          ? `تحميل بطاقات PDF (${targetStudents.length})`
                          : `Download Cards PDF (${targetStudents.length})`}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Deduct Points Modal (Student or Whole Class) */}
      {deductModalOpen && !readOnly && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => !deductingPoints && setDeductModalOpen(false)}
        >
          <form
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const pts = Math.round(Number(deductPoints));
              if (!Number.isFinite(pts) || pts <= 0) {
                onNotify(
                  lang === 'ar' ? 'أدخل عدداً صحيحاً موجباً من النقاط.' : 'Enter a positive number of points.',
                  'error',
                );
                return;
              }
              if (deductScope === 'student' && !deductStudentId) {
                onNotify(lang === 'ar' ? 'اختر طالباً.' : 'Select a student.', 'error');
                return;
              }
              if (deductScope === 'class' && !deductClassId) {
                onNotify(lang === 'ar' ? 'اختر فصلاً.' : 'Select a class.', 'error');
                return;
              }
              setDeductingPoints(true);
              try {
                const res = await apiRequest<{
                  ok: boolean;
                  points_deducted: number;
                  deducted_students_count: number;
                  total_affected_teams: number;
                }>('/api/points/deduct', {
                  method: 'POST',
                  body: JSON.stringify({
                    scope: deductScope,
                    student_id: deductScope === 'student' ? deductStudentId : undefined,
                    class_id: deductScope === 'class' ? deductClassId : undefined,
                    points: pts,
                    reason: deductReason.trim() || undefined,
                  }),
                });
                onNotify(
                  lang === 'ar'
                    ? `تم خصم ${res.points_deducted} نقطة من ${res.deducted_students_count} طالب وتحديث ${res.total_affected_teams} فريق فانتازي.`
                    : `Deducted ${res.points_deducted} pts from ${res.deducted_students_count} student${res.deducted_students_count === 1 ? '' : 's'} across ${res.total_affected_teams} Fantasy team${res.total_affected_teams === 1 ? '' : 's'}.`,
                  'success',
                );
                setDeductModalOpen(false);
                await onRefresh();
              } catch (err: any) {
                onNotify(
                  err?.message || (lang === 'ar' ? 'تعذر خصم النقاط.' : 'Could not deduct points.'),
                  'error',
                );
              } finally {
                setDeductingPoints(false);
              }
            }}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
                  <MinusCircle className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'ar' ? 'خصم نقاط من طالب أو فصل' : 'Deduct Points'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {lang === 'ar'
                      ? 'يُحدّث النقاط والترتيب وجميع فرق Fantasy Champion التي تضم الطالب.'
                      : 'Updates score, ranking, and every Fantasy Champion team with the student.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={deductingPoints}
                onClick={() => setDeductModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="Close deduct points modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setDeductScope('student')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  deductScope === 'student' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                {lang === 'ar' ? 'طالب واحد' : 'Single Student'}
              </button>
              <button
                type="button"
                onClick={() => setDeductScope('class')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  deductScope === 'class' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                {lang === 'ar' ? 'فصل كامل' : 'Whole Class'}
              </button>
            </div>

            {deductScope === 'student' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'الطالب' : 'Student'}
                </label>
                <select
                  value={deductStudentId}
                  onChange={(e) => setDeductStudentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">{lang === 'ar' ? 'اختر طالباً…' : 'Select a student…'}</option>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name} ({st.score} {lang === 'ar' ? 'نقطة' : 'pts'})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'الفصل' : 'Class'}
                </label>
                <select
                  value={deductClassId}
                  onChange={(e) => setDeductClassId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">{lang === 'ar' ? 'اختر فصلاً…' : 'Select a class…'}</option>
                  {classes.map((cls) => {
                    const count = students.filter((st) => st.class_id === cls.id).length;
                    return (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} ({count} {lang === 'ar' ? 'طالب' : 'students'})
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'النقاط المخصومة' : 'Points'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  required
                  value={deductPoints}
                  onChange={(e) => setDeductPoints(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'السبب (اختياري)' : 'Reason (optional)'}
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={deductReason}
                  onChange={(e) => setDeductReason(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: سلوك غير مناسب' : 'e.g. Missed deadline'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {lang === 'ar'
                ? 'سيتم خصم النقاط من رصيد الطالب وترتيبه في اللوحة، وكذلك من نقاط فريقه في Fantasy Champion ومن كل فريق آخر يحتوي على هذا الطالب (×2 للقائد).'
                : 'This lowers the student’s score and ranking, and deducts points from their own Fantasy Champion team as well as every other team that drafted them (2× if Captain).'}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={deductingPoints}
                onClick={() => setDeductModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={
                  deductingPoints ||
                  (deductScope === 'student' ? !deductStudentId : !deductClassId)
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                <MinusCircle className="h-3.5 w-3.5" />
                {deductingPoints
                  ? lang === 'ar'
                    ? 'جارٍ الخصم…'
                    : 'Deducting…'
                  : lang === 'ar'
                    ? `تأكيد خصم ${deductPoints || 0} نقطة`
                    : `Deduct ${deductPoints || 0} pts`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manage Class Modal: Teachers, Subjects & Students */}
      {managingClass && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => !savingManageClass && setManagingClass(null)}
        >
          <form
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            onSubmit={handleSaveManageClass}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                  <Users className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {lang === 'ar' ? `إدارة الفصل: ${managingClass.name}` : `Manage Class: ${managingClass.name}`}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {lang === 'ar'
                      ? 'عيّن المعلمين والمواد الدراسية وأضف أو انقل الطلاب إلى هذا الفصل.'
                      : 'Assign teachers and subjects to this class, and add or organize its students.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingManageClass}
                onClick={() => setManagingClass(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Basic Class Info */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'اسم الفصل' : 'Class Name'}
                  </label>
                  <input
                    type="text"
                    required
                    value={manageClassName}
                    onChange={(e) => setManageClassName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'الصف الدراسي' : 'Year Group'}
                  </label>
                  <select
                    value={manageClassYearGroup}
                    onChange={(e) => setManageClassYearGroup(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="">{lang === 'ar' ? 'غير محدد' : 'Unset'}</option>
                    {yearGroupOptions.map((yg) => (
                      <option key={yg} value={yg}>
                        {yg}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {lang === 'ar' ? 'المرحلة' : 'Stage'}
                  </label>
                  <input
                    type="text"
                    value={manageClassStage}
                    onChange={(e) => setManageClassStage(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Assigned Subjects */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    {lang === 'ar'
                      ? `المواد المقررة للفصل (${manageClassSubjectIds.length})`
                      : `Class Subjects (${manageClassSubjectIds.length})`}
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setManageClassSubjectIds(subjects.map((s) => s.id))}
                      className="font-semibold text-teal-700 hover:underline cursor-pointer"
                    >
                      {lang === 'ar' ? 'تحديد الكل' : 'Select All'}
                    </button>
                    {manageClassSubjectIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setManageClassSubjectIds([])}
                        className="font-semibold text-slate-500 hover:underline cursor-pointer"
                      >
                        {lang === 'ar' ? 'مسح' : 'Clear'}
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  {lang === 'ar'
                    ? 'سيرى طلاب هذا الفصل هذه المواد افتراضياً (ما لم يتم تخصيص مواد مختلفة لطالب معين).'
                    : 'Students in this class inherit these subjects by default unless overridden per student.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {subjects.map((sub) => {
                    const checked = manageClassSubjectIds.includes(sub.id);
                    return (
                      <label
                        key={sub.id}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition ${
                          checked
                            ? 'border-teal-500 bg-teal-50 text-teal-900 font-semibold'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setManageClassSubjectIds((prev) =>
                              checked ? prev.filter((id) => id !== sub.id) : [...prev, sub.id],
                            )
                          }
                        />
                        <span>
                          {sub.icon} {sub.name}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Assigned Teachers */}
              {(() => {
                const schoolTeachers = teachers.filter(
                  (t) => !managingClass.school_id || t.school_id === managingClass.school_id,
                );
                return (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        {lang === 'ar'
                          ? `المعلمون المسؤولون عن الفصل (${manageClassTeacherIds.length})`
                          : `Assigned Teachers (${manageClassTeacherIds.length})`}
                      </span>
                      {manageClassTeacherIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setManageClassTeacherIds([])}
                          className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                        >
                          {lang === 'ar' ? 'مسح' : 'Clear'}
                        </button>
                      )}
                    </div>
                    {schoolTeachers.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        {lang === 'ar' ? 'لا يوجد معلمون في هذه المدرسة بعد.' : 'No teachers found in this school yet.'}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 max-h-40 overflow-y-auto pe-1">
                        {schoolTeachers.map((t) => {
                          const checked = manageClassTeacherIds.includes(t.id);
                          const tSubNames = subjects
                            .filter((sub) => (t.subject_ids || []).includes(sub.id))
                            .map((sub) => sub.name)
                            .join(', ');
                          return (
                            <label
                              key={t.id}
                              className={`flex items-start gap-2 rounded-lg border p-2 text-xs cursor-pointer transition ${
                                checked
                                  ? 'border-blue-500 bg-blue-50 text-blue-950'
                                  : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="mt-0.5"
                                checked={checked}
                                onChange={() =>
                                  setManageClassTeacherIds((prev) =>
                                    checked ? prev.filter((id) => id !== t.id) : [...prev, t.id],
                                  )
                                }
                              />
                              <div className="min-w-0">
                                <span className="block font-semibold truncate">{t.full_name}</span>
                                <span className="block text-[10px] text-slate-500 truncate">
                                  {tSubNames || t.staff_title || (lang === 'ar' ? 'معلم' : 'Teacher')}
                                </span>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Add / Manage Students in Class */}
              {(() => {
                const schoolStudents = students.filter(
                  (st) => !managingClass.school_id || st.school_id === managingClass.school_id,
                );
                const selectedSet = new Set(manageClassStudentIds);
                const q = manageClassStudentSearch.trim().toLowerCase();
                const filteredStudents = schoolStudents.filter((st) => {
                  if (manageClassStudentFilter === 'in_class' && !selectedSet.has(st.id)) return false;
                  if (manageClassStudentFilter === 'unassigned' && st.class_id && !selectedSet.has(st.id)) return false;
                  if (!q) return true;
                  return (
                    st.full_name.toLowerCase().includes(q) ||
                    (st.username || '').toLowerCase().includes(q) ||
                    (st.year_group || '').toLowerCase().includes(q)
                  );
                });

                return (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        {lang === 'ar'
                          ? `طلاب الفصل (${manageClassStudentIds.length} محدد من ${schoolStudents.length})`
                          : `Students in Class (${manageClassStudentIds.length} selected of ${schoolStudents.length})`}
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        {(['all', 'unassigned', 'in_class'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setManageClassStudentFilter(mode)}
                            className={`rounded-md px-2 py-0.5 font-semibold cursor-pointer ${
                              manageClassStudentFilter === mode
                                ? 'bg-slate-900 text-white'
                                : 'bg-white border border-slate-200 text-slate-600'
                            }`}
                          >
                            {mode === 'all'
                              ? lang === 'ar' ? 'الكل' : 'All'
                              : mode === 'unassigned'
                                ? lang === 'ar' ? 'بدون فصل' : 'Unassigned'
                                : lang === 'ar' ? 'في هذا الفصل' : 'In Class'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <input
                      type="search"
                      value={manageClassStudentSearch}
                      onChange={(e) => setManageClassStudentSearch(e.target.value)}
                      placeholder={lang === 'ar' ? 'ابحث باسم الطالب أو اسم المستخدم…' : 'Search student by name or username…'}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />

                    {filteredStudents.length === 0 ? (
                      <p className="py-3 text-center text-xs text-slate-500">
                        {lang === 'ar' ? 'لا يوجد طلاب مطابقون.' : 'No matching students found.'}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-48 overflow-y-auto pe-1">
                        {filteredStudents.map((st) => {
                          const checked = selectedSet.has(st.id);
                          const otherCls =
                            st.class_id && st.class_id !== managingClass.id
                              ? classes.find((x) => x.id === st.class_id)?.name
                              : null;
                          return (
                            <label
                              key={st.id}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition ${
                                checked
                                  ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                                  : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setManageClassStudentIds((prev) =>
                                      checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                                    )
                                  }
                                />
                                <div className="min-w-0">
                                  <span className="block font-semibold truncate">{st.full_name}</span>
                                  <span className="block text-[10px] text-slate-500 truncate">
                                    {st.year_group || (lang === 'ar' ? 'صف غير محدد' : 'No Year')}
                                    {otherCls ? ` · ${lang === 'ar' ? 'حالياً:' : 'Currently:'} ${otherCls}` : ''}
                                  </span>
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5 bg-slate-50/70">
              <button
                type="button"
                disabled={savingManageClass}
                onClick={() => setManagingClass(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingManageClass}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                {savingManageClass
                  ? lang === 'ar' ? 'جارٍ الحفظ…' : 'Saving…'
                  : lang === 'ar' ? 'حفظ تعيينات الفصل' : 'Save Class Assignments'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assign Teacher to Classes & Specific Students Modal (Admins, HoDs, HoSs) */}
      {assignModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => !assignSaving && setAssignModalOpen(false)}
        >
          <form
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            onSubmit={handleSaveTeacherAssignments}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                  <UserCheck className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {lang === 'ar'
                      ? 'تعيين المعلمين للفصول أو الطلاب'
                      : 'Assign Teacher to Classes & Students'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isOwnerOrAdmin
                      ? lang === 'ar'
                        ? 'اختر أي معلم وعيّنه لفصول محددة أو لطلاب محددين دون حذف المعلمين الآخرين.'
                        : 'Select any teacher and assign them to specific classes or students without removing other teachers.'
                      : lang === 'ar'
                        ? 'عيّن نفسك أو المعلمين الذين تشرف عليهم لفصول أو طلاب محددين.'
                        : 'Assign yourself or any teacher you supervise to specific classes or individual students.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={assignSaving}
                onClick={() => setAssignModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {assignLoading ? (
              <div className="flex-1 p-10 text-center text-sm text-slate-500">
                {lang === 'ar' ? 'جارٍ تحميل الفصول والطلاب…' : 'Loading classes and students…'}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Step 1: Select Teacher */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-800">
                    {lang === 'ar' ? '١. اختر المعلم' : '1. Select Teacher'}
                  </label>
                  <select
                    required
                    value={assignTargetTeacherId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setAssignTargetTeacherId(nextId);
                      syncAssignSelectionsForTeacher(nextId, assignDirectoryClasses, assignDirectoryStudents);
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900"
                  >
                    <option value="">{lang === 'ar' ? 'اختر معلماً…' : 'Select a teacher…'}</option>
                    {assignDirectoryTeachers.map((t) => {
                      const subNames = subjects
                        .filter((sub) => (t.subject_ids || []).includes(sub.id))
                        .map((sub) => sub.name)
                        .join(', ');
                      return (
                        <option key={t.id} value={t.id}>
                          {t.full_name}
                          {subNames ? ` — ${subNames}` : t.staff_title ? ` — ${t.staff_title}` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Step 2: Assign to Classes */}
                {(() => {
                  const qCls = assignClassSearch.trim().toLowerCase();
                  const filteredClasses = assignDirectoryClasses.filter((c) => {
                    if (!qCls) return true;
                    return (
                      c.name.toLowerCase().includes(qCls) ||
                      (c.year_group || c.stage || '').toLowerCase().includes(qCls)
                    );
                  });
                  return (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800">
                          {lang === 'ar'
                            ? `٢. الفصول المعيّنة (${assignSelectedClassIds.length})`
                            : `2. Assign to Classes (${assignSelectedClassIds.length})`}
                        </span>
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setAssignSelectedClassIds(assignDirectoryClasses.map((c) => c.id))}
                            className="font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'تحديد الكل' : 'Select All'}
                          </button>
                          {assignSelectedClassIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setAssignSelectedClassIds([])}
                              className="font-semibold text-slate-500 hover:underline cursor-pointer"
                            >
                              {lang === 'ar' ? 'مسح' : 'Clear'}
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="text"
                        value={assignClassSearch}
                        onChange={(e) => setAssignClassSearch(e.target.value)}
                        placeholder={lang === 'ar' ? 'بحث في الفصول…' : 'Search classes…'}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                      />
                      {filteredClasses.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          {lang === 'ar' ? 'لا توجد فصول مطابقة.' : 'No matching classes found.'}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 max-h-44 overflow-y-auto pe-1">
                          {filteredClasses.map((c) => {
                            const checked = assignSelectedClassIds.includes(c.id);
                            const stCount = assignDirectoryStudents.filter((s) => s.class_id === c.id).length;
                            const otherCount = (c.teacher_ids || []).filter((id) => id !== assignTargetTeacherId).length;
                            return (
                              <label
                                key={c.id}
                                className={`flex items-start gap-2 rounded-lg border p-2 text-xs cursor-pointer transition ${
                                  checked
                                    ? 'border-blue-500 bg-blue-50 text-blue-950'
                                    : 'border-slate-200 bg-white text-slate-700'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  className="mt-0.5"
                                  checked={checked}
                                  onChange={() =>
                                    setAssignSelectedClassIds((prev) =>
                                      checked ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                                    )
                                  }
                                />
                                <div className="min-w-0">
                                  <span className="block font-semibold truncate">{c.name}</span>
                                  <span className="block text-[10px] text-slate-500 truncate">
                                    {(c.year_group || c.stage || (lang === 'ar' ? 'بدون صف' : 'No Year'))}
                                    {` · ${stCount} ${lang === 'ar' ? 'طالب' : 'students'}`}
                                    {otherCount > 0
                                      ? ` · ${otherCount} ${lang === 'ar' ? 'معلم آخر' : 'other teacher(s)'}`
                                      : ''}
                                  </span>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Step 3: Assign to Specific Students */}
                {(() => {
                  const qStu = assignStudentSearch.trim().toLowerCase();
                  const filteredStudents = assignDirectoryStudents.filter((st) => {
                    if (assignStudentClassFilter === 'assigned' && !assignSelectedStudentIds.includes(st.id)) {
                      return false;
                    }
                    if (
                      assignStudentClassFilter !== 'all' &&
                      assignStudentClassFilter !== 'assigned' &&
                      st.class_id !== assignStudentClassFilter
                    ) {
                      return false;
                    }
                    if (!qStu) return true;
                    return (
                      st.full_name.toLowerCase().includes(qStu) ||
                      (st.username || '').toLowerCase().includes(qStu) ||
                      (st.year_group || '').toLowerCase().includes(qStu)
                    );
                  });
                  return (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800">
                          {lang === 'ar'
                            ? `٣. طلاب محددون (${assignSelectedStudentIds.length})`
                            : `3. Assign to Specific Students (${assignSelectedStudentIds.length})`}
                        </span>
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setAssignSelectedStudentIds((prev) =>
                                Array.from(new Set([...prev, ...filteredStudents.map((s) => s.id)])),
                              )
                            }
                            className="font-semibold text-teal-700 hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'تحديد الظاهر' : 'Select Visible'}
                          </button>
                          {assignSelectedStudentIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setAssignSelectedStudentIds([])}
                              className="font-semibold text-slate-500 hover:underline cursor-pointer"
                            >
                              {lang === 'ar' ? 'مسح' : 'Clear'}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={assignStudentSearch}
                          onChange={(e) => setAssignStudentSearch(e.target.value)}
                          placeholder={lang === 'ar' ? 'بحث بالاسم أو المستخدم…' : 'Search student name or username…'}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                        />
                        <select
                          value={assignStudentClassFilter}
                          onChange={(e) => setAssignStudentClassFilter(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                        >
                          <option value="all">{lang === 'ar' ? 'كل الطلاب' : 'All Students'}</option>
                          <option value="assigned">
                            {lang === 'ar' ? 'المعيّنون لهذا المعلم فقط' : 'Assigned to This Teacher Only'}
                          </option>
                          {assignDirectoryClasses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      {filteredStudents.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          {lang === 'ar' ? 'لا يوجد طلاب مطابقون.' : 'No matching students found.'}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 max-h-52 overflow-y-auto pe-1">
                          {filteredStudents.map((st) => {
                            const checked = assignSelectedStudentIds.includes(st.id);
                            const clsName = assignDirectoryClasses.find((c) => c.id === st.class_id)?.name;
                            return (
                              <label
                                key={st.id}
                                className={`flex items-start gap-2 rounded-lg border p-2 text-xs cursor-pointer transition ${
                                  checked
                                    ? 'border-teal-500 bg-teal-50 text-teal-950'
                                    : 'border-slate-200 bg-white text-slate-700'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  className="mt-0.5"
                                  checked={checked}
                                  onChange={() =>
                                    setAssignSelectedStudentIds((prev) =>
                                      checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                                    )
                                  }
                                />
                                <div className="min-w-0">
                                  <span className="block font-semibold truncate">{st.full_name}</span>
                                  <span className="block text-[10px] text-slate-500 truncate">
                                    {clsName || (lang === 'ar' ? 'بدون فصل' : 'No Class')}
                                    {st.year_group ? ` · ${st.year_group}` : ''}
                                  </span>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5 bg-slate-50/70">
              <button
                type="button"
                disabled={assignSaving}
                onClick={() => setAssignModalOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={assignSaving || assignLoading || !assignTargetTeacherId}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                {assignSaving
                  ? lang === 'ar'
                    ? 'جارٍ الحفظ…'
                    : 'Saving…'
                  : lang === 'ar'
                    ? 'حفظ تعيينات المعلم'
                    : 'Save Teacher Assignments'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Per-Student Custom Subject Assignment Modal */}
      {subjectStudent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => !savingStudentSubjects && setSubjectStudent(null)}
        >
          <form
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            onSubmit={handleSaveStudentSubjects}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                  <BookOpen className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {lang === 'ar' ? `مواد الطالب: ${subjectStudent.full_name}` : `Subjects for ${subjectStudent.full_name}`}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {classes.find((c) => c.id === subjectStudent.class_id)?.name ||
                      (lang === 'ar' ? 'بدون فصل' : 'No Class')}
                    {subjectStudent.year_group ? ` · ${subjectStudent.year_group}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingStudentSubjects}
                onClick={() => setSubjectStudent(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(() => {
              const stuCls = classes.find((c) => c.id === subjectStudent.class_id);
              const clsSubList = subjects.filter((sub) => (stuCls?.subject_ids || []).includes(sub.id));
              return (
                <div className="space-y-3">
                  <label
                    className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition ${
                      subjectStudentMode === 'inherit'
                        ? 'border-teal-500 bg-teal-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="studentSubjectMode"
                      checked={subjectStudentMode === 'inherit'}
                      onChange={() => setSubjectStudentMode('inherit')}
                      className="mt-0.5"
                    />
                    <div className="text-xs min-w-0">
                      <span className="block font-bold text-slate-900">
                        {lang === 'ar' ? 'اتباع مواد الفصل الدراسي' : 'Follow Class Subjects'}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-600">
                        {clsSubList.length > 0
                          ? clsSubList.map((s) => `${s.icon} ${s.name}`).join(' · ')
                          : lang === 'ar'
                            ? 'لم يتم تحديد مواد للفصل (يظهر الافتراضي)'
                            : 'Class has no specific subjects set (default visibility)'}
                      </span>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition ${
                      subjectStudentMode === 'custom'
                        ? 'border-amber-500 bg-amber-50/60'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="studentSubjectMode"
                      checked={subjectStudentMode === 'custom'}
                      onChange={() => setSubjectStudentMode('custom')}
                      className="mt-0.5"
                    />
                    <div className="text-xs min-w-0">
                      <span className="block font-bold text-slate-900">
                        {lang === 'ar' ? 'تخصيص مواد مختلفة لهذا الطالب' : 'Assign Custom / Different Subjects'}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-600">
                        {lang === 'ar'
                          ? 'تجاوز مواد الفصل وتحديد المواد التي يدرسها هذا الطالب فقط.'
                          : 'Override the class default and pick the exact subjects for this student.'}
                      </span>
                    </div>
                  </label>

                  {subjectStudentMode === 'custom' && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-700">
                          {lang === 'ar'
                            ? `المواد المختارة (${subjectStudentIds.length})`
                            : `Selected Subjects (${subjectStudentIds.length})`}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSubjectStudentIds(subjects.map((s) => s.id))}
                            className="font-semibold text-teal-700 hover:underline cursor-pointer"
                          >
                            {lang === 'ar' ? 'الكل' : 'All'}
                          </button>
                          {subjectStudentIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSubjectStudentIds([])}
                              className="font-semibold text-slate-500 hover:underline cursor-pointer"
                            >
                              {lang === 'ar' ? 'مسح' : 'Clear'}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto">
                        {subjects.map((sub) => {
                          const checked = subjectStudentIds.includes(sub.id);
                          return (
                            <label
                              key={sub.id}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition ${
                                checked
                                  ? 'border-amber-500 bg-amber-50 text-amber-950 font-semibold'
                                  : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setSubjectStudentIds((prev) =>
                                    checked ? prev.filter((id) => id !== sub.id) : [...prev, sub.id],
                                  )
                                }
                              />
                              <span>
                                {sub.icon} {sub.name}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={savingStudentSubjects}
                onClick={() => setSubjectStudent(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingStudentSubjects}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                {savingStudentSubjects
                  ? lang === 'ar' ? 'جارٍ الحفظ…' : 'Saving…'
                  : lang === 'ar' ? 'حفظ مواد الطالب' : 'Save Student Subjects'}
              </button>
            </div>
          </form>
        </div>
      )}
      <SchoolPortalModal
        school={portalQrSchool}
        onClose={() => setPortalQrSchool(null)}
        onNotify={onNotify}
      />
    </div>
  );
};
