import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import {
  Form, Input, Button, Steps, Select, InputNumber,
  Checkbox, Row, Col, Alert, App, Typography,
} from "antd";
import {
  UserOutlined, MailOutlined, PhoneOutlined,
  HomeOutlined, BookOutlined, SolutionOutlined, WalletOutlined, LockOutlined,
  ArrowLeftOutlined, ArrowRightOutlined, CheckCircleOutlined, CopyOutlined,
  UserSwitchOutlined, SafetyCertificateOutlined, QrcodeOutlined,
} from "@ant-design/icons";
import { registrationAPI } from "../../api/registration";
import { programsAPI } from "../../api/programs";
import { coursesAPI } from "../../api/courses";

const CONSENT_POLICY_VERSION = "2026.04";

// Design tokens matching the registration page's original premium design system.
const COLOR_PRIMARY = "#0ea5e9";
const COLOR_SECONDARY = "#0284c7";
const COLOR_EMERALD = "#10b981";
const COLOR_CYAN = "#06b6d4";
const COLOR_TEXT_MAIN = "#0f172a";
const COLOR_TEXT_MUTED = "#475569";
const COLOR_TEXT_DIM = "#94a3b8";
const COLOR_BORDER = "#e2e8f0";
const FONT_HEADING = "'Outfit', sans-serif";

const UPI_ID = "pasalaganesh38-1@okhdfcbank";
const UPI_PAYEE_NAME = "Ganesh Pasala";

const DEGREE_LEVELS = [
  { value: "diploma", label: "Diploma" },
  { value: "bachelors", label: "Bachelor's" },
  { value: "masters", label: "Master's" },
  { value: "phd", label: "PhD" },
  { value: "other", label: "Other" },
];

const sectionCardStyle = {
  background: "#ffffff",
  border: `1px solid ${COLOR_BORDER}`,
  borderRadius: 24,
  padding: 32,
  boxShadow: "0 10px 25px -5px rgba(0,0,0,0.05), 0 8px 10px -6px rgba(0,0,0,0.03)",
  marginBottom: 24,
};

function fieldLabel(text) {
  return (
    <span style={{ fontSize: 12.5, fontWeight: 600, color: COLOR_TEXT_DIM, letterSpacing: 0.4, textTransform: "uppercase" }}>
      {text}
    </span>
  );
}

function SectionHeader({ icon, title, subtitle, emerald }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16, borderBottom: `1px solid ${COLOR_BORDER}`, paddingBottom: 20, marginBottom: 28 }}>
      <div
        style={{
          width: 48, height: 48, borderRadius: 12, flexShrink: 0,
          background: emerald
            ? `linear-gradient(135deg, ${COLOR_EMERALD} 0%, ${COLOR_CYAN} 100%)`
            : `linear-gradient(135deg, ${COLOR_PRIMARY} 0%, ${COLOR_SECONDARY} 100%)`,
          display: "flex", alignItems: "center", justifyContent: "center",
          color: "#ffffff", fontSize: 20,
          boxShadow: emerald ? "0 4px 12px rgba(16,185,129,0.2)" : "0 4px 12px rgba(14,165,233,0.2)",
        }}
      >
        {icon}
      </div>
      <div>
        <h2 style={{ fontFamily: FONT_HEADING, fontSize: 21, fontWeight: 700, color: COLOR_TEXT_MAIN, margin: 0, letterSpacing: 0.2 }}>
          {title}
        </h2>
        {subtitle && <p style={{ fontSize: 13, color: COLOR_TEXT_MUTED, marginTop: 2 }}>{subtitle}</p>}
      </div>
    </div>
  );
}

function apiErrorMessage(err, fallback) {
  const apiErr = err.response?.data?.error;
  const fieldError = apiErr?.details ? Object.values(apiErr.details).flat()[0] : null;
  return fieldError || apiErr?.message || fallback;
}

export default function RegisterPage() {
  const [currentStep, setCurrentStep] = useState(0);
  const [step1Data, setStep1Data] = useState(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [studentId, setStudentId] = useState(null);
  const [programName, setProgramName] = useState(null);
  const [searchParams] = useSearchParams();
  const [step1Form] = Form.useForm();
  const [detailsForm] = Form.useForm();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const feeQrRef = useRef(null);

  // OTP ownership-verification gate (shown between Step 1 and Step 2 only when
  // Step 1 finds an existing identity that already has a registration)
  const [requiresVerification, setRequiresVerification] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [verificationToken, setVerificationToken] = useState("");

  // Dynamic batch-type / program state
  const [batchTypes, setBatchTypes] = useState([]);
  const [selectedBatchType, setSelectedBatchType] = useState(null);
  const [programs, setPrograms] = useState([]);
  const [programsLoading, setProgramsLoading] = useState(false);
  const [selectedProgramSlug, setSelectedProgramSlug] = useState(null);

  // Known from Step 1's response, drives whether Step 2 asks for a password
  const [requiresPasswordSetup, setRequiresPasswordSetup] = useState(false);

  const programSlug = searchParams.get("program");
  const presetBatchType = searchParams.get("batchType");

  const selectedProgram = programs.find((p) => p.slug === selectedProgramSlug) || null;
  const requiresFeeStep = !!selectedProgram && Number(selectedProgram.price) > 0;
  const registrationFeePaying = Form.useWatch("registration_fee_paying", detailsForm);
  const totalAmount = Form.useWatch("total_amount", detailsForm);

  useEffect(() => {
    programsAPI.batchTypes().then((res) => {
      setBatchTypes(res.data?.data || res.data || []);
    }).catch(() => {});
  }, []);

  // Arriving from a program's own page: preselect its batch type + program.
  // Tracked in state (not just the form field) so the batch-type resolver
  // below re-runs correctly regardless of whether batchTypes or this fetch
  // resolves first.
  const [presetBatchTypeCode, setPresetBatchTypeCode] = useState(presetBatchType || null);

  useEffect(() => {
    if (programSlug) {
      coursesAPI.detail(programSlug).then((res) => {
        const data = res.data?.data || res.data;
        setProgramName(data?.name);
        if (data?.batch_type) {
          detailsForm.setFieldValue("batch_type_code", data.batch_type);
          detailsForm.setFieldValue("program_slug", programSlug);
          setSelectedProgramSlug(programSlug);
          setPresetBatchTypeCode(data.batch_type);
        }
      }).catch(() => {});
    } else if (presetBatchType) {
      detailsForm.setFieldValue("batch_type_code", presetBatchType);
    }
  }, [programSlug, presetBatchType, detailsForm]);

  // Fetch a batch type's programs for display, without touching any
  // already-selected program (shared by the user-driven change below and by
  // resolving a ?program=slug preselect, which must not clobber it).
  const loadProgramsForBatchType = useCallback((bt) => {
    setPrograms([]);
    if (bt?.requires_program) {
      setProgramsLoading(true);
      coursesAPI.list({ batch_type: bt.code }).then((res) => {
        const results = res.data?.data?.results || res.data?.results || res.data?.data || res.data || [];
        setPrograms(Array.isArray(results) ? results : []);
      }).catch(() => setPrograms([])).finally(() => setProgramsLoading(false));
    }
  }, []);

  // User explicitly picked a different batch type: reset any program selection.
  const onBatchTypeChange = useCallback((code) => {
    const bt = batchTypes.find((b) => b.code === code) || null;
    setSelectedBatchType(bt);
    detailsForm.setFieldValue("program_slug", undefined);
    setSelectedProgramSlug(null);
    loadProgramsForBatchType(bt);
  }, [batchTypes, detailsForm, loadProgramsForBatchType]);

  // Resolve the preselected batch type once both the batch-type list and any
  // ?program=slug preselect have arrived — re-runs on either dependency, so
  // it works regardless of which one resolves first. Only sets
  // selectedBatchType + loads its programs — must NOT reset
  // program_slug/selectedProgramSlug, since a ?program=slug preselect may
  // already have set them.
  useEffect(() => {
    const code = presetBatchTypeCode || detailsForm.getFieldValue("batch_type_code");
    if (code && batchTypes.length && !selectedBatchType) {
      const bt = batchTypes.find((b) => b.code === code) || null;
      setSelectedBatchType(bt);
      loadProgramsForBatchType(bt);
    }
  }, [batchTypes, presetBatchTypeCode, selectedBatchType, detailsForm, loadProgramsForBatchType]);

  // Live UPI QR code for the declared "paying now" amount — same CDN/library
  // approach and UPI ID already used (and proven in production) for the
  // post-registration "Pay Fee" flow on the Profile page.
  useEffect(() => {
    if (!requiresFeeStep) return;
    const amount = Number(registrationFeePaying);
    if (!amount || amount <= 0) return;

    const generateQR = () => {
      if (feeQrRef.current && window.QRCode) {
        feeQrRef.current.innerHTML = "";
        try {
          const name = `${step1Data?.first_name || ""}_${step1Data?.last_name || ""}`.trim().replace(/\s+/g, "_") || "Student";
          const transactionNote = `${name}_RegFee_${selectedBatchType?.code || ""}`;
          const upiUri = `upi://pay?pa=${UPI_ID}&pn=${encodeURIComponent(UPI_PAYEE_NAME)}&am=${amount}&cu=INR&tn=${encodeURIComponent(transactionNote)}`;
          new window.QRCode(feeQrRef.current, {
            text: upiUri, width: 176, height: 176,
            colorDark: "#1a0533", colorLight: "#ffffff",
            correctLevel: window.QRCode.CorrectLevel.M,
          });
        } catch (_err) {
          feeQrRef.current.innerHTML = "<p style='color:#ef4444;font-size:12px;padding:20px;'>QR Code Error</p>";
        }
      }
    };

    if (window.QRCode) {
      generateQR();
    } else {
      const script = document.createElement("script");
      script.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
      script.async = true;
      script.onload = generateQR;
      document.head.appendChild(script);
    }
  }, [requiresFeeStep, registrationFeePaying, step1Data, selectedBatchType]);

  const handleStep1 = async (values) => {
    setLoading(true);
    try {
      const res = await registrationAPI.step1(values);
      const data = res.data?.data || res.data;
      setStep1Data(values);
      setRequiresPasswordSetup(data.requires_password_setup);
      if (data.requires_verification) {
        setRequiresVerification(true);
        await registrationAPI.requestOtp(values.email);
        setOtpSent(true);
      } else {
        setCurrentStep(1);
      }
    } catch (err) {
      message.error(apiErrorMessage(err, "Registration failed. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (values) => {
    setLoading(true);
    try {
      const res = await registrationAPI.verifyOtp({ email: step1Data.email, otp_code: values.otp_code });
      const data = res.data?.data || res.data;
      setVerificationToken(data.verification_token);
      setRequiresVerification(false);
      setCurrentStep(1);
    } catch (err) {
      message.error(apiErrorMessage(err, "Invalid or expired code. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    try {
      await registrationAPI.requestOtp(step1Data.email);
      message.success("A new code has been sent.");
    } catch (err) {
      message.error(apiErrorMessage(err, "Could not resend the code."));
    }
  };

  const handleDetailsSubmit = async (values) => {
    setLoading(true);
    try {
      const step2Payload = {
        email: step1Data.email,
        verification_token: verificationToken,
        dob: values.dob,
        parent_phone: values.parent_phone,
        city: values.city,
        college: values.college,
        branch: values.branch,
        degree_level: values.degree_level,
        graduation_year: values.graduation_year,
        current_year: values.current_year,
        batch_type_code: values.batch_type_code,
        program_slug: values.program_slug || "",
        why_join: values.why_join,
        terms_agreed: values.terms_agreed,
      };
      const step2Res = await registrationAPI.step2(step2Payload);
      const step2Data = step2Res.data?.data || step2Res.data;

      const step3Payload = {
        registration_id: step2Data.registration_id,
        email: step1Data.email,
        total_amount: requiresFeeStep ? values.total_amount : 0,
        registration_fee_paying: requiresFeeStep ? values.registration_fee_paying : 0,
        consent_policy_version: CONSENT_POLICY_VERSION,
      };
      if (requiresPasswordSetup) {
        step3Payload.password = values.password;
        step3Payload.confirm_password = values.confirm_password;
      }
      const step3Res = await registrationAPI.step3(step3Payload);
      const step3Data = step3Res.data?.data || step3Res.data;
      setStudentId(step3Data.student_id);
      setDone(true);
    } catch (err) {
      message.error(apiErrorMessage(err, "Could not complete your registration. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  const copyStudentId = () => {
    if (studentId) {
      navigator.clipboard?.writeText(studentId);
      message.success("Student ID copied");
    }
  };

  // Success screen
  if (done) {
    return (
      <div style={{ background: "#f4f9fd", minHeight: "100vh", display: "flex", justifyContent: "center", alignItems: "center", padding: 24 }}>
        <div data-testid="registration-success" style={{ ...sectionCardStyle, width: "100%", maxWidth: 600, textAlign: "center", marginBottom: 0 }}>
          <div
            style={{
              width: 64, height: 64, borderRadius: "50%", margin: "0 auto 16px",
              background: `linear-gradient(135deg, ${COLOR_EMERALD} 0%, ${COLOR_CYAN} 100%)`,
              display: "flex", alignItems: "center", justifyContent: "center",
              boxShadow: "0 4px 12px rgba(16,185,129,0.25)",
            }}
          >
            <CheckCircleOutlined style={{ fontSize: 30, color: "#ffffff" }} />
          </div>
          <h2 style={{ fontFamily: FONT_HEADING, fontSize: 26, fontWeight: 800, color: COLOR_TEXT_MAIN, marginBottom: 8 }}>
            Registration Confirmed!
          </h2>
          <p style={{ color: COLOR_TEXT_MUTED, marginBottom: 24 }}>
            {programName
              ? `You've registered for ${programName}. We'll be in touch soon.`
              : "Your registration has been submitted. We'll be in touch soon."}
          </p>
          <div
            style={{
              background: "linear-gradient(135deg, rgba(14,165,233,0.05) 0%, rgba(2,132,199,0.03) 100%)",
              border: `1px solid ${COLOR_BORDER}`, borderRadius: 14,
              padding: 16, marginBottom: 24,
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 1.5, textTransform: "uppercase", color: COLOR_TEXT_MUTED, marginBottom: 4 }}>
              Student ID
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              <Typography.Text strong style={{ fontSize: 22, fontFamily: "monospace", color: COLOR_PRIMARY }}>
                {studentId}
              </Typography.Text>
              <Button type="text" icon={<CopyOutlined />} onClick={copyStudentId} />
            </div>
          </div>
          <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
            <Button type="primary" onClick={() => navigate("/signin")}>
              Sign In
            </Button>
            <Button onClick={() => navigate("/programs")}>
              Browse Programs
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ background: "#f4f9fd", minHeight: "100vh" }}>
      <section style={{ textAlign: "center", padding: "48px 24px 24px" }}>
        <h1 style={{ fontFamily: FONT_HEADING, fontSize: "clamp(28px, 5vw, 40px)", fontWeight: 800, color: COLOR_TEXT_MAIN, letterSpacing: -0.5, marginBottom: 12 }}>
          {programName ? `Register for ${programName}` : "Student Registration"}
        </h1>
        <p style={{ fontSize: 16, color: COLOR_TEXT_MUTED, maxWidth: 560, margin: "0 auto" }}>
          Join Algonex — complete the form below to create your student profile.
        </p>
      </section>

      <div style={{ maxWidth: 820, margin: "0 auto", padding: "8px 24px 48px" }}>
        <Steps
          current={currentStep}
          items={[
            { title: "Basic Info" },
            { title: "Profile Details" },
            { title: "Done" },
          ]}
          style={{ marginBottom: 32 }}
        />

        {/* Step 1: Personal details, or its OTP ownership-verification gate */}
        {currentStep === 0 && requiresVerification && (
          <div style={sectionCardStyle}>
            <SectionHeader icon={<SafetyCertificateOutlined />} title="Verify it's you" />
            <p style={{ color: COLOR_TEXT_MUTED, marginBottom: 24 }}>
              We found an existing Algonex profile for {step1Data?.email}. Enter the code we just sent to
              continue registering for another program under your existing Student ID.
            </p>
            <Form layout="vertical" onFinish={handleVerifyOtp} size="large">
              <Form.Item
                name="otp_code"
                label={fieldLabel("Verification Code")}
                rules={[{ required: true, message: "Please enter the 6-digit code" }]}
              >
                <Input maxLength={6} placeholder="123456" style={{ borderRadius: 14 }} />
              </Form.Item>
              <Form.Item>
                <Button type="primary" htmlType="submit" block loading={loading}>
                  Verify & Continue
                </Button>
              </Form.Item>
            </Form>
            <div style={{ textAlign: "center" }}>
              {otpSent && <Button type="link" onClick={handleResendOtp}>Resend code</Button>}
            </div>
          </div>
        )}

        {currentStep === 0 && !requiresVerification && (
          <div style={sectionCardStyle}>
            <SectionHeader icon={<UserOutlined />} title="Section A: Basic Information" subtitle="Tell us who you are" />

            <Form
              form={step1Form}
              layout="vertical"
              onFinish={handleStep1}
              size="large"
              initialValues={step1Data || {}}
            >
              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="first_name"
                    label={fieldLabel("First Name")}
                    rules={[{ required: true, message: "Please enter your first name" }]}
                  >
                    <Input prefix={<UserOutlined />} placeholder="First name" style={{ borderRadius: 14 }} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="last_name"
                    label={fieldLabel("Last Name")}
                    rules={[{ required: true, message: "Please enter your last name" }]}
                  >
                    <Input prefix={<UserOutlined />} placeholder="Last name" style={{ borderRadius: 14 }} />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                name="email"
                label={fieldLabel("Email Address")}
                rules={[
                  { required: true, message: "Please enter your email" },
                  { type: "email", message: "Please enter a valid email" },
                ]}
              >
                <Input prefix={<MailOutlined />} placeholder="you@example.com" style={{ borderRadius: 14 }} />
              </Form.Item>

              <Form.Item
                name="phone"
                label={fieldLabel("Phone Number")}
                rules={[
                  { required: true, message: "Please enter your phone number" },
                  { pattern: /^[6-9]\d{9}$/, message: "Please enter a valid 10-digit mobile number" },
                ]}
              >
                <Input prefix={<PhoneOutlined />} placeholder="+91 98765 43210" style={{ borderRadius: 14 }} />
              </Form.Item>

              <Form.Item>
                <Button type="primary" htmlType="submit" block loading={loading}>
                  Continue <ArrowRightOutlined />
                </Button>
              </Form.Item>
            </Form>

            <div style={{ textAlign: "center", marginTop: 8 }}>
              Already have an account? <Link to="/signin">Sign in</Link>
            </div>
          </div>
        )}

        {/* Step 2: Profile Details — academic + program/batch + (dynamic) fee + password */}
        {currentStep === 1 && (
          <Form form={detailsForm} layout="vertical" onFinish={handleDetailsSubmit} size="large">
            <div style={sectionCardStyle}>
              <SectionHeader icon={<HomeOutlined />} title="Section B: Personal & Academic Details" subtitle="Help us match you with the right program" />

              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item name="dob" label={fieldLabel("Date of Birth")} rules={[{ required: true, message: "Please enter your date of birth" }]}>
                    <Input type="date" style={{ borderRadius: 14 }} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    name="parent_phone"
                    label={fieldLabel("Parent/Guardian Contact")}
                    rules={[
                      { required: true, message: "Please enter a parent/guardian contact number" },
                      { pattern: /^[6-9]\d{9}$/, message: "Please enter a valid 10-digit mobile number" },
                    ]}
                  >
                    <Input prefix={<PhoneOutlined />} placeholder="+91 98765 43210" style={{ borderRadius: 14 }} />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item name="city" label={fieldLabel("Location")} rules={[{ required: true, message: "Please enter your city/location" }]}>
                <Input placeholder="Bangalore" style={{ borderRadius: 14 }} />
              </Form.Item>

              <Row gutter={16}>
                <Col xs={24}>
                  <Form.Item name="college" label={fieldLabel("College / Institution")} rules={[{ required: true, message: "Please enter your college" }]}>
                    <Input prefix={<BookOutlined />} placeholder="Indian Institute of Technology" style={{ borderRadius: 14 }} />
                  </Form.Item>
                </Col>
              </Row>
              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item name="branch" label={fieldLabel("Department / Branch")} rules={[{ required: true, message: "Please enter your branch" }]}>
                    <Input placeholder="Computer Science" style={{ borderRadius: 14 }} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="current_year" label={fieldLabel("Current Academic Year / Passed Out")} rules={[{ required: true, message: "Please select your current year" }]}>
                    <Input placeholder="e.g. 3rd Year or Passed Out" style={{ borderRadius: 14 }} />
                  </Form.Item>
                </Col>
              </Row>
              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item name="degree_level" label={fieldLabel("Degree Level")}>
                    <Select placeholder="Select degree" options={DEGREE_LEVELS} allowClear style={{ borderRadius: 14 }} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="graduation_year" label={fieldLabel("Graduation Year")}>
                    <InputNumber placeholder="2027" min={2000} max={2035} style={{ width: "100%", borderRadius: 14 }} />
                  </Form.Item>
                </Col>
              </Row>
            </div>

            <div style={sectionCardStyle}>
              <SectionHeader icon={<SolutionOutlined />} title="Section C: Program & Batch" />

              {programName && (
                <Alert type="success" showIcon message={`Registering for: ${programName}`} style={{ marginBottom: 16, borderRadius: 14 }} />
              )}
              <Form.Item
                name="batch_type_code"
                label={fieldLabel("Registration Type")}
                rules={[{ required: true, message: "Please select a registration type" }]}
              >
                <Select
                  placeholder="Select registration type"
                  onChange={onBatchTypeChange}
                  options={batchTypes.map((bt) => ({ value: bt.code, label: bt.display_name }))}
                  style={{ borderRadius: 14 }}
                />
              </Form.Item>
              {selectedBatchType?.requires_program && (
                <Form.Item
                  name="program_slug"
                  label={fieldLabel("Program / Batch")}
                  rules={[{ required: true, message: "Please select a program" }]}
                >
                  <Select
                    placeholder="Select a program"
                    loading={programsLoading}
                    onChange={setSelectedProgramSlug}
                    options={programs.map((p) => ({ value: p.slug, label: p.name }))}
                    style={{ borderRadius: 14 }}
                  />
                </Form.Item>
              )}
              <Form.Item
                name="why_join"
                label={fieldLabel("Why do you want to join ALGONEX?")}
                rules={[{ required: true, message: "Please tell us why you want to join" }]}
              >
                <Input.TextArea rows={3} placeholder="Tell us what you're expecting to learn, build or achieve through this program..." style={{ borderRadius: 14 }} />
              </Form.Item>
            </div>

            {requiresFeeStep && (
              <div style={sectionCardStyle}>
                <SectionHeader
                  icon={<WalletOutlined />}
                  title="Section D: Payment Gateway"
                  subtitle="Complete your fee payment to finalize registration"
                  emerald
                />

                {/* Student / program summary banner */}
                <div
                  style={{
                    display: "flex", alignItems: "center", gap: 16,
                    background: "linear-gradient(135deg, rgba(14,165,233,0.05) 0%, rgba(2,132,199,0.02) 100%)",
                    border: "1px solid rgba(14,165,233,0.12)", borderRadius: 14,
                    padding: "16px 20px", marginBottom: 28,
                  }}
                >
                  <div
                    style={{
                      width: 44, height: 44, borderRadius: "50%", flexShrink: 0,
                      background: `linear-gradient(135deg, ${COLOR_PRIMARY}, ${COLOR_SECONDARY})`,
                      display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 18,
                    }}
                  >
                    <UserSwitchOutlined />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: FONT_HEADING, fontSize: 16, fontWeight: 700, color: COLOR_TEXT_MAIN }}>
                      {step1Data ? `${step1Data.first_name} ${step1Data.last_name}` : "Student"}
                    </div>
                    <div style={{ fontSize: 12.5, color: COLOR_TEXT_MUTED }}>
                      {selectedProgram?.name || "Program"} • {selectedBatchType?.display_name || "Batch"}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: "uppercase", color: COLOR_TEXT_MUTED }}>
                      Total Fee
                    </div>
                    <div style={{ fontFamily: FONT_HEADING, fontSize: 18, fontWeight: 800, color: COLOR_TEXT_MAIN }}>
                      ₹{Number(totalAmount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </div>

                <Row gutter={24}>
                  <Col xs={24} sm={10}>
                    <div
                      style={{
                        border: `1px dashed ${COLOR_BORDER}`, borderRadius: 18, padding: 24,
                        display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", height: "100%",
                        justifyContent: "center",
                      }}
                    >
                      {Number(registrationFeePaying) > 0 ? (
                        <>
                          <div ref={feeQrRef} style={{ width: 176, height: 176, marginBottom: 12 }} />
                          <span style={{ fontSize: 13, fontWeight: 700, color: COLOR_PRIMARY, marginBottom: 8 }}>
                            <QrcodeOutlined /> Scan to Pay
                          </span>
                          <div style={{ fontSize: 13, color: COLOR_TEXT_MUTED }}>{UPI_PAYEE_NAME}</div>
                          <div style={{ fontSize: 12, color: COLOR_TEXT_DIM }}>{UPI_ID}</div>
                        </>
                      ) : (
                        <>
                          <QrcodeOutlined style={{ fontSize: 48, color: COLOR_TEXT_DIM, marginBottom: 12 }} />
                          <h3 style={{ fontFamily: FONT_HEADING, fontSize: 16, marginBottom: 6 }}>Scan QR Code</h3>
                          <p style={{ fontSize: 13, color: COLOR_TEXT_MUTED }}>
                            Enter the amount you're paying now to generate your payment QR code.
                          </p>
                        </>
                      )}
                    </div>
                  </Col>
                  <Col xs={24} sm={14}>
                    <Form.Item
                      name="total_amount"
                      label={fieldLabel("Total Amount (agreed with Algonex)")}
                      rules={[{ required: true, message: "Please enter the total amount" }]}
                    >
                      <InputNumber min={0} precision={2} style={{ width: "100%", borderRadius: 14 }} prefix="₹" />
                    </Form.Item>
                    <Form.Item
                      name="registration_fee_paying"
                      label={fieldLabel("Amount to Pay Now")}
                      dependencies={["total_amount"]}
                      rules={[
                        { required: true, message: "Please enter the amount you're paying now" },
                        ({ getFieldValue }) => ({
                          validator(_, value) {
                            const total = getFieldValue("total_amount");
                            if (value == null || total == null || value <= total) return Promise.resolve();
                            return Promise.reject("Cannot exceed the total amount");
                          },
                        }),
                      ]}
                    >
                      <InputNumber min={0} precision={2} style={{ width: "100%", borderRadius: 14 }} prefix="₹" />
                    </Form.Item>
                    <div
                      style={{
                        display: "flex", justifyContent: "space-between", alignItems: "center",
                        background: "#f0fdfa", border: "1px solid #99f6e4", borderRadius: 14,
                        padding: "12px 16px",
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.8, textTransform: "uppercase", color: "#0f766e" }}>
                        Balance Amount
                      </span>
                      <span style={{ fontFamily: FONT_HEADING, fontSize: 18, fontWeight: 800, color: "#0f766e" }}>
                        ₹{Number((totalAmount || 0) - (registrationFeePaying || 0)).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  </Col>
                </Row>

                <Alert
                  type="info"
                  showIcon
                  style={{ marginTop: 20, borderRadius: 14 }}
                  message="Scan the QR code with any UPI app (GPay, PhonePe, Paytm, etc.). You can also pay directly from your Profile page any time after registering."
                />
              </div>
            )}

            {requiresPasswordSetup && (
              <div style={sectionCardStyle}>
                <SectionHeader icon={<LockOutlined />} title="Set Up Your Password" />

                <Form.Item
                  name="password"
                  label={fieldLabel("Password")}
                  rules={[
                    { required: true, message: "Please enter a password" },
                    { min: 8, message: "Password must be at least 8 characters" },
                  ]}
                >
                  <Input.Password prefix={<LockOutlined />} placeholder="At least 8 characters" style={{ borderRadius: 14 }} />
                </Form.Item>
                <Form.Item
                  name="confirm_password"
                  label={fieldLabel("Confirm Password")}
                  dependencies={["password"]}
                  rules={[
                    { required: true, message: "Please confirm your password" },
                    ({ getFieldValue }) => ({
                      validator(_, value) {
                        if (!value || getFieldValue("password") === value) return Promise.resolve();
                        return Promise.reject("Passwords do not match");
                      },
                    }),
                  ]}
                >
                  <Input.Password prefix={<LockOutlined />} placeholder="Re-enter your password" style={{ borderRadius: 14 }} />
                </Form.Item>
              </div>
            )}

            <div style={sectionCardStyle}>
              <Form.Item
                name="terms_agreed"
                valuePropName="checked"
                rules={[{ validator: (_, v) => (v ? Promise.resolve() : Promise.reject("You must agree to the terms")) }]}
                style={{ marginBottom: 20 }}
              >
                <Checkbox>
                  I agree to the <Link to="/terms" target="_blank">Terms of Service</Link> and{" "}
                  <Link to="/privacy" target="_blank">Privacy Policy</Link>, and verify that all information
                  provided is accurate and correct.
                </Checkbox>
              </Form.Item>

              <div style={{ display: "flex", gap: 12 }}>
                <Button onClick={() => setCurrentStep(0)} style={{ flex: "0 0 auto", borderRadius: 14 }}>
                  <ArrowLeftOutlined /> Back
                </Button>
                <Button type="primary" htmlType="submit" block loading={loading} style={{ borderRadius: 14 }}>
                  Complete Registration <CheckCircleOutlined />
                </Button>
              </div>
            </div>
          </Form>
        )}
      </div>
    </div>
  );
}
